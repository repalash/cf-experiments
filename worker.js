import {
  $Database,
  $DatabaseRawImpl,
  teenyHono,
  generateMigrations,
  InternalKV,
  MigrationHelperRaw,
  OpenApiExtension,
  PocketUIExtension,
} from './teenybase_lib_0.0.15.js'
import { config } from './config.js'
import { MIGRATE_UI_HTML } from './migrate_ui.html.js'

const MIGRATE_UI_USER = 'admin'
const MIGRATE_UI_PASSWORD = 'change-me'

function requireBasicAuth(c) {
  const header = c.req.header('authorization') || ''
  const expected = 'Basic ' + btoa(`${MIGRATE_UI_USER}:${MIGRATE_UI_PASSWORD}`)
  if (header !== expected) {
    return new Response('Authentication required', {
      status: 401,
      headers: { 'www-authenticate': 'Basic realm="Teeny Migrations", charset="UTF-8"' },
    })
  }
  return null
}

// Throwaway, superadmin-by-construction DB for admin endpoints. Mirrors the CLI's
// $DatabaseNode pattern: raw D1 adapter + kv + migrationHelper, never touches user
// auth state. One instance per request; gated entirely by HTTP Basic auth above.
function getAdminDb(c) {
  const db = new $DatabaseRawImpl(c.env.TEENY_PRIMARY_DB)
  db.auth.superadmin = true
  const kv = new InternalKV(db, config._kvTableName)
  const helper = new MigrationHelperRaw(db, kv)
  return { db, kv, helper }
}

const app = teenyHono(async (c) => {
  const db = new $Database(c, config, c.env.TEENY_PRIMARY_DB)
  // Swagger UI at /api/v1/doc/ui and admin UI at /api/v1/pocket/
  // — same as teenybase CLI's "deploy" output hints at.
  db.extensions.push(new OpenApiExtension(db, true))
  db.extensions.push(new PocketUIExtension(db))
  return db
}, undefined, { logger: false, cors: true })

// Read what has actually been applied to D1 (from the internal KV table's
// $settings row). Returns undefined on a fresh DB — generateMigrations treats
// that as "create everything", matching the CLI's initial-deploy behavior.
async function getAppliedSettings(c) {
  const { helper } = getAdminDb(c)
  return (await helper.dbSettings().catch(() => null)) ?? undefined
}

// Returns the currently-applied config, stripped of the fields teenybase
// auto-manages (`version`, `'//'` comment) so it's drop-in ready to replace
// the object in the user's worker-side config.js.
app.get('/_teeny/migrate/applied-config', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  const applied = await getAppliedSettings(c)
  if (!applied) return c.json({ config: null })
  const { version, '//': _meta, ...clean } = applied
  return c.json({ config: clean })
})

app.get('/_teeny/migrate', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  // Expose both configs to the UI: `applied` (what's in D1) drives the editor
  // prefill and sync detection; `imported` is what the worker code thinks the
  // schema should be (from config.js) — used by the "Sync from config.js" button.
  const applied = await getAppliedSettings(c)
  const { kv, helper } = getAdminDb(c)
  const data = {
    applied: applied ?? null,
    imported: config,
    tables: { kv: kv.tableName, migrations: helper.tableName },
  }
  const html = MIGRATE_UI_HTML.replace('__CONFIG_DATA__', JSON.stringify(data))
  return c.html(html)
})

// Status: metadata-table presence + applied count + next index + config sync.
app.get('/_teeny/migrate/status', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail

  // Names come from the helper/kv instances (single source of truth in teenybase).
  const { kv, helper } = getAdminDb(c)
  const kvTable = kv.tableName
  const migrationsTable = helper.tableName

  let kvReady = false
  let migrationsReady = false
  let appliedCount = 0
  let lastName = null
  let nextIndex = 0

  try {
    await c.env.TEENY_PRIMARY_DB.prepare(`SELECT 1 FROM "${kvTable}" LIMIT 1`).first()
    kvReady = true
  } catch { /* table missing */ }

  try {
    const row = await c.env.TEENY_PRIMARY_DB
      .prepare(`SELECT COUNT(*) AS n, MAX(name) AS last FROM "${migrationsTable}"`)
      .first()
    migrationsReady = true
    appliedCount = Number(row?.n ?? 0)
    lastName = row?.last ?? null
    if (lastName) {
      const n = parseInt(String(lastName).split('_')[0], 10)
      if (Number.isFinite(n)) nextIndex = n + 1
    }
  } catch { /* table missing */ }

  // Config sync: does the imported config (worker's config.js) match what's applied to D1?
  // "not-applied" means the DB has never been bootstrapped from any config (fresh install
  // or setup-done-but-never-applied). "in-sync" / "out-of-sync" are self-explanatory.
  let configSync = 'not-applied'
  if (kvReady && migrationsReady) {
    const applied = await getAppliedSettings(c)
    if (applied) {
      try {
        const { migrations } = generateMigrations(config, applied, 0)
        configSync = migrations.length === 0 ? 'in-sync' : 'out-of-sync'
      } catch { configSync = 'out-of-sync' }
    }
  }

  return c.json({
    setup: { kv: kvReady, migrations: migrationsReady },
    appliedCount,
    lastName,
    nextIndex,
    configSync,
  })
})

// Preview only. Baseline is whatever's applied to D1 (not the imported config),
// so first-time deploys correctly show full-create migrations.
app.post('/_teeny/migrate/generate', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const next = body?.config
  if (!next || typeof next !== 'object') return c.json({ error: 'Request body must be { config, startIndex? }' }, 400)
  const startIndex = Number.isFinite(body?.startIndex) ? Math.max(0, body.startIndex | 0) : 0

  try {
    const prev = await getAppliedSettings(c)
    const { migrations, extraLogs, changes } = generateMigrations(next, prev, startIndex)
    return c.json({ migrations, extraLogs, changes })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

// Setup — creates the metadata tables whose names come from InternalKV /
// MigrationHelperRaw defaults (not hardcoded here). Idempotent.
app.post('/_teeny/migrate/setup', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  const { kv, helper } = getAdminDb(c)
  try {
    await kv.setup(0)
    await helper.setup(0)
    return c.json({ ok: true, message: 'Metadata tables ready.' })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 500)
  }
})

// Apply the config-diff migration set. Recomputes from the provided next config.
app.post('/_teeny/migrate/apply-diff', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const next = body?.config
  if (!next || typeof next !== 'object') return c.json({ error: 'Request body must be { config, startIndex? }' }, 400)
  const startIndex = Number.isFinite(body?.startIndex) ? Math.max(0, body.startIndex | 0) : 0

  const approved = Array.isArray(body?.approvedMigrations) ? body.approvedMigrations : null
  if (!approved) return c.json({ error: 'approvedMigrations array is required (send the migrations the user confirmed)' }, 400)

  const { helper } = getAdminDb(c)
  try {
    const prev = (await helper.dbSettings().catch(() => null)) ?? undefined
    const { migrations, extraLogs, changes, config: resolvedNext } = generateMigrations(next, prev, startIndex)

    // Guard against state drift between preview and apply: if the DB changed
    // (e.g. another client applied migrations), the recomputed set won't match
    // what the user saw. Reject — don't silently apply something unexpected.
    // Explicit field-by-field compare avoids JSON.stringify key-order footguns.
    const migrationsEqual = (a, b) => {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
      for (let i = 0; i < a.length; i++) {
        if (a[i]?.name !== b[i]?.name || a[i]?.sql !== b[i]?.sql) return false
      }
      return true
    }
    if (!migrationsEqual(approved, migrations)) {
      return c.json({
        error: 'Database state changed since preview was generated. Click Generate preview again to see current state.',
        code: 'DRIFT',
      }, 409)
    }

    if (!migrations.length) {
      return c.json({ applied: [], migrations: [], changes, extraLogs, note: 'No changes to apply.' })
    }
    const applied = await helper.apply(migrations, resolvedNext)
    return c.json({ applied, migrations, changes, extraLogs })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

// Build the SQL that wipes every user-owned table. Leaves alone:
//   - SQLite system tables (sqlite_*) — can't be dropped anyway
//   - D1 internals (e.g. _cf_KV) — D1's authorizer rejects DROP with SQLITE_AUTH
// Teenybase's own underscore-prefixed metadata tables (kv + migrations) are
// whitelisted through the helper/kv instances — the single source of truth.
async function buildClearSql(c) {
  const { kv, helper } = getAdminDb(c)
  const teenybaseInternal = new Set([kv.tableName, helper.tableName])
  const rows = await c.env.TEENY_PRIMARY_DB
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
  const allTables = (rows?.results ?? []).map(r => r.name)
  const names = allTables.filter(n => !n.startsWith('_') || teenybaseInternal.has(n))
  const skipped = allTables.filter(n => n.startsWith('_') && !teenybaseInternal.has(n))
  const stmts = names.map(n => `DROP TABLE IF EXISTS "${n}"`)
  const sql = stmts.length
    ? stmts.join(';\n') + ';'
    : '-- No tables to drop.'
  return { names, stmts, sql, skipped }
}

app.get('/_teeny/migrate/clear-preview', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  const { names, sql, skipped } = await buildClearSql(c)
  return c.json({ names, sql, skipped })
})

// Wipes all user-created tables (and thus indexes, triggers, data). Leaves
// SQLite system tables alone. Intended for "try the whole flow again" testing.
app.post('/_teeny/migrate/clear', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  const { stmts } = await buildClearSql(c)
  if (!stmts.length) return c.json({ ok: true, dropped: 0, message: 'Nothing to drop.' })
  // Run one at a time. D1's authorizer rejects DDL (DROP) inside batched
  // transactions with SQLITE_AUTH, but individual .run() calls are fine.
  const dropped = []
  for (const s of stmts) {
    try {
      await c.env.TEENY_PRIMARY_DB.prepare(s).run()
      dropped.push(s)
    } catch (e) {
      return c.json({
        error: `Failed at: ${s}\n${String(e?.message ?? e)}`,
        dropped,
      }, 500)
    }
  }
  return c.json({ ok: true, dropped: dropped.length })
})

// Apply arbitrary named SQL as a single migration.
app.post('/_teeny/migrate/apply-custom', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const sql = typeof body?.sql === 'string' ? body.sql.trim() : ''
  if (!name) return c.json({ error: 'Migration name is required' }, 400)
  if (!/\.sql$/i.test(name)) return c.json({ error: 'Migration name must end in .sql' }, 400)
  if (!sql) return c.json({ error: 'SQL body is empty' }, 400)

  const { helper } = getAdminDb(c)
  try {
    // Preserve whatever settings are currently stored — custom SQL shouldn't rewind them.
    const stored = await helper.dbSettings().catch(() => null)
    const current = stored ?? config
    const applied = await helper.apply([{ name, sql }], current)
    return c.json({ applied })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

export default app
