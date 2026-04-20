// ─────────────────────────────────────────────────────────────────────────────
// Endpoints served by this worker (grep target for "what exists"):
//
//   USER-FACING TEENYBASE API (via teenyHono, needs config.js to parse)
//     /api/v1/table/{table}/[select|list|view/:id|insert|update|edit/:id|delete]
//     /api/v1/table/{table}/auth/[sign-up|login-password|refresh-token|...]
//     /api/v1/health             health check
//     /api/v1/doc/ui             Swagger UI (OpenApiExtension)
//     /api/v1/pocket/            admin CRUD UI (PocketUIExtension)
//
//   MIGRATION ADMIN UI (Basic-auth gated, independent of config.js validity)
//     GET  /_teeny/migrate                  HTML admin page
//     GET  /_teeny/migrate/status           metadata table presence + drift state
//     GET  /_teeny/migrate/applied-config   stripped snapshot of what's in KV
//     GET  /_teeny/migrate/history          rows from _db_migrations, chronological
//     GET  /_teeny/migrate/clear-preview    SQL that /clear would execute
//     POST /_teeny/migrate/generate         diff preview (no writes)
//     POST /_teeny/migrate/setup            create _ddb_internal_kv + _db_migrations
//     POST /_teeny/migrate/apply-diff       apply approved migrations to D1
//     POST /_teeny/migrate/apply-custom     run arbitrary named SQL + record it
//     POST /_teeny/migrate/clear            drop every user table
//
// ─────────────────────────────────────────────────────────────────────────────

import {
  $Database,
  $DatabaseRawImpl,
  teenyHono,
  generateMigrations,
  InternalKV,
  MigrationHelperRaw,
  OpenApiExtension,
  PocketUIExtension,
  jsonStringify,
} from './teenybase_lib_0.0.15.js'
import { config } from './config.js'
import { renderMigrateUI } from './migrate_ui.html.js'
import { q, stripManagedFields, migrationsEqual, createAdminGate, buildClearSql } from './worker-utils.js'

// HTTP Basic auth credentials. Change before deploying.
// NOTE: ASCII only — btoa() throws on non-Latin-1 chars.
const MIGRATE_UI_USER = 'admin'
const MIGRATE_UI_PASSWORD = 'password'

const adminGate = createAdminGate(MIGRATE_UI_USER, MIGRATE_UI_PASSWORD)

// Throwaway superadmin DB for admin endpoints — mirrors the CLI's $DatabaseNode pattern.
function getAdminDb(c) {
  const db = new $DatabaseRawImpl(c.env.TEENY_PRIMARY_DB)
  db.auth.superadmin = true
  const kv = new InternalKV(db, config._kvTableName)
  const helper = new MigrationHelperRaw(db, kv)
  return { db, kv, helper }
}

const app = teenyHono(async (c) => {
  // Skip $Database for admin routes — a config.js typo only breaks /api/*, admin UI stays up.
  if (c.req.path.startsWith('/_teeny/migrate')) return null
  const db = new $Database(c, config, c.env.TEENY_PRIMARY_DB)
  db.extensions.push(new OpenApiExtension(db, true))
  db.extensions.push(new PocketUIExtension(db))
  return db
}, undefined, { logger: false, cors: true })

app.use('/_teeny/migrate', adminGate)
app.use('/_teeny/migrate/*', adminGate)

// Current applied config from KV $settings. Undefined on fresh DB (treated as "create everything").
async function getAppliedSettings(c) {
  const { helper } = getAdminDb(c)
  return (await helper.dbSettings().catch(() => null)) ?? undefined
}


app.get('/_teeny/migrate/applied-config', async (c) => {
  const applied = await getAppliedSettings(c)
  if (!applied) return c.json({ config: null })
  return c.json({ config: stripManagedFields(applied) })
})

app.get('/_teeny/migrate', async (c) => {
  // applied (from D1) drives editor pre-fill; imported (from config.js) is for "Sync from config.js".
  const applied = await getAppliedSettings(c)
  const { kv, helper } = getAdminDb(c)
  const data = {
    applied: applied ? stripManagedFields(applied) : null,
    imported: stripManagedFields(config),
    tables: { kv: kv.tableName, migrations: helper.tableName },
  }
  return c.html(renderMigrateUI(data), 200, {
    // CSP allows inline <script>/<style> because the whole UI ships as one HTML blob.
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'none'; " +
      "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; " +
      "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; " +
      "connect-src 'self'; " +
      "img-src 'self' data:; " +
      "frame-ancestors 'none'; " +
      "base-uri 'none'",
  })
})

app.get('/_teeny/migrate/status', async (c) => {

  const { kv, helper } = getAdminDb(c)
  const kvTable = kv.tableName
  const migrationsTable = helper.tableName

  let kvReady = false
  let migrationsReady = false
  let appliedCount = 0
  let lastName = null
  let nextIndex = 0

  try {
    await c.env.TEENY_PRIMARY_DB.prepare(`SELECT 1 FROM ${q(kvTable)} LIMIT 1`).first()
    kvReady = true
  } catch { /* table missing */ }

  try {
    // maxIdx looks only at NNNN_-prefixed names so custom-SQL entries can't
    // corrupt the counter. CAST to INTEGER to keep it correct past 9999.
    const row = await c.env.TEENY_PRIMARY_DB
      .prepare(
        `SELECT
           COUNT(*) AS n,
           (SELECT name FROM ${q(migrationsTable)} ORDER BY id DESC LIMIT 1) AS last,
           (SELECT MAX(CAST(substr(name,1,4) AS INTEGER)) FROM ${q(migrationsTable)}
              WHERE name GLOB '[0-9][0-9][0-9][0-9]_*') AS maxIdx
         FROM ${q(migrationsTable)}`,
      )
      .first()
    migrationsReady = true
    appliedCount = Number(row?.n ?? 0)
    lastName = row?.last ?? null
    if (row?.maxIdx != null && Number.isFinite(Number(row.maxIdx))) nextIndex = Number(row.maxIdx) + 1
  } catch { /* table missing */ }

  // "not-applied" = DB has never been bootstrapped from any config.
  let configSync = 'not-applied'
  let applied = null
  if (kvReady && migrationsReady) {
    applied = (await getAppliedSettings(c)) ?? null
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
    // Drift baseline: client echoes this back on /apply-diff. Server compares
    // JSON.stringify(current applied) to this at apply time — mismatch means
    // someone else applied in between.
    applied,
  })
})

// Preview only. Baseline = current applied config (fresh DB → full-create migrations).
// Returns `applied` for the client to echo back on /apply-diff as the drift baseline.
app.post('/_teeny/migrate/generate', async (c) => {
  let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const next = body?.config
  if (!next || typeof next !== 'object') return c.json({ error: 'Request body must be { config, startIndex? }' }, 400)
  const startIndex = Number.isFinite(body?.startIndex) ? Math.max(0, body.startIndex | 0) : 0

  try {
    const prev = await getAppliedSettings(c)
    const { migrations, extraLogs, changes } = generateMigrations(stripManagedFields(next), prev, startIndex)
    return c.json({ migrations, extraLogs, changes, applied: prev ?? null })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

// Idempotent — creates the kv + migrations tables (names come from the instances, not hardcoded).
app.post('/_teeny/migrate/setup', async (c) => {
  const { kv, helper } = getAdminDb(c)
  try {
    await kv.setup(0)
    await helper.setup(0)
    return c.json({ ok: true, message: 'Metadata tables ready.' })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 500)
  }
})

// Three call patterns into one endpoint, distinguished by the body:
//   1. Auto migrations    — isCustom:false, approvedMigrations = what /generate returned.
//                           Server recomputes + compares against approvedMigrations (drift check).
//   2. Custom SQL override — isCustom:true, approvedMigrations = [{name, sql}] the user edited.
//                           Server trusts user's migrations; baseline-applied check still applies.
//   3. Mark config.js as applied — isCustom:true, approvedMigrations = [].
//                           No SQL runs; $settings advances to match the edited config.
//                           Use when D1 already matches config.js (post manual SQL, backup restore, etc).
//
// In ALL patterns: `baselineApplied` (the applied-config snapshot the client saw at
// preview time, returned by /generate or /status) is compared to a fresh read of
// $settings. If the stored config has changed, someone else applied in between — DRIFT.
app.post('/_teeny/migrate/apply-diff', async (c) => {
  let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const next = body?.config
  if (!next || typeof next !== 'object') return c.json({ error: 'Request body must be { config, approvedMigrations, startIndex?, isCustom?, baselineApplied? }' }, 400)
  const startIndex = Number.isFinite(body?.startIndex) ? Math.max(0, body.startIndex | 0) : 0
  const approved = Array.isArray(body?.approvedMigrations) ? body.approvedMigrations : null
  if (!approved) return c.json({ error: 'approvedMigrations array is required (send the migrations the user confirmed; empty array marks config as applied without running any SQL)' }, 400)
  const isCustom = body?.isCustom === true
  // null for fresh DB; undefined = client didn't send it (treat as null).
  const baselineApplied = (body?.baselineApplied === undefined) ? null : body.baselineApplied

  const { helper } = getAdminDb(c)
  try {
    // Drift: compare baselineApplied (what client saw at preview) to current $settings.
    // apply-custom doesn't rewrite $settings, so it correctly doesn't trigger this.
    // Sorted jsonStringify to avoid false DRIFTs from key-order differences.
    const prev = (await helper.dbSettings().catch(() => null)) ?? undefined
    if (jsonStringify(prev ?? null) !== jsonStringify(baselineApplied)) {
      return c.json({
        error: 'Database state changed since preview was generated (another apply ran). Click Generate preview again.',
        code: 'DRIFT',
      }, 409)
    }

    const { migrations, extraLogs, changes, config: resolvedNext } = generateMigrations(stripManagedFields(next), prev, startIndex)
    // resolvedNext null = edited config equals prev → no-op.
    if (!resolvedNext) {
      return c.json({ applied: [], migrations: [], changes: null, extraLogs: extraLogs ?? [], note: 'Already in sync.', alreadyInSync: true })
    }

    // Auto-migration path only: check approvedMigrations matches server recompute.
    if (!isCustom && !migrationsEqual(approved, migrations)) {
      return c.json({
        error: 'Preview SQL no longer matches. Click Generate preview again.',
        code: 'DRIFT',
      }, 409)
    }

    const applied = await helper.apply(approved, resolvedNext)
    // Client uses this to skip the copy-into-worker.js modal (nothing to paste).
    const configMatchesImported =
      jsonStringify(stripManagedFields(resolvedNext)) === jsonStringify(stripManagedFields(config))
    return c.json({ applied, migrations: approved, changes, extraLogs, configMatchesImported })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

function internalTables(c) {
  const { kv, helper } = getAdminDb(c)
  return [kv.tableName, helper.tableName]
}

// List all rows from _db_migrations in chronological order.
app.get('/_teeny/migrate/history', async (c) => {
  const { helper } = getAdminDb(c)
  try {
    const migrations = await helper.list()
    return c.json({ migrations })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e), migrations: [] }, 500)
  }
})

app.get('/_teeny/migrate/clear-preview', async (c) => {
  return c.json(await buildClearSql(c.env.TEENY_PRIMARY_DB, internalTables(c)))
})

app.post('/_teeny/migrate/clear', async (c) => {
  const { stmts } = await buildClearSql(c.env.TEENY_PRIMARY_DB, internalTables(c))
  if (!stmts.length) return c.json({ ok: true, dropped: 0, message: 'Nothing to drop.' })
  const db = c.env.TEENY_PRIMARY_DB
  // FK OFF around the drop loop: drops are in sqlite_master order (not topological).
  // Run one-at-a-time because D1 rejects DDL inside a batched transaction.
  const dropped = []
  try {
    await db.prepare('PRAGMA foreign_keys = OFF').run()
    for (const s of stmts) {
      try {
        await db.prepare(s).run()
        dropped.push(s)
      } catch (e) {
        return c.json({ error: `Failed at: ${s}\n${String(e?.message ?? e)}`, dropped }, 500)
      }
    }
  } finally {
    await db.prepare('PRAGMA foreign_keys = ON').run().catch(() => {})
  }
  return c.json({ ok: true, dropped: dropped.length })
})

app.post('/_teeny/migrate/apply-custom', async (c) => {
  let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const sql = typeof body?.sql === 'string' ? body.sql.trim() : ''
  if (!name) return c.json({ error: 'Migration name is required' }, 400)
  if (!/\.sql$/i.test(name)) return c.json({ error: 'Migration name must end in .sql' }, 400)
  // NNNN_ prefix is reserved for auto-generated migrations (collision guard).
  if (/^\d{4}_/.test(name)) {
    return c.json({ error: 'Custom names cannot start with a 4-digit prefix (reserved for auto-generated migrations).' }, 400)
  }
  if (!sql) return c.json({ error: 'SQL body is empty' }, 400)

  const { helper } = getAdminDb(c)
  try {
    // Require an applied baseline — otherwise writing imported config as $settings
    // on a fresh DB would lie to the drift detector.
    const stored = await helper.dbSettings().catch(() => null)
    if (!stored) {
      return c.json({
        error: 'No config has been applied yet. Run a config-diff migration (Generate preview → Apply) before using custom SQL.',
      }, 409)
    }
    const applied = await helper.apply([{ name, sql }], stored)
    return c.json({ applied })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

export default app
