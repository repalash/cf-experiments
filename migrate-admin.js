// Migration admin sub-app. Mount into your worker with:
//
//   import { createMigrateAdmin } from './migrate-admin.js'
//   app.route('/_teeny/migrate', createMigrateAdmin({ config, password: 'hunter2' }))
//
// Routes (all HTTP Basic auth + CSRF + D1-binding gated):
//   GET  /                   → HTML admin page
//   GET  /status             → metadata tables + drift state + baseline
//   GET  /applied-config     → stripped applied config for copy-paste
//   GET  /history            → rows from _db_migrations
//   GET  /clear-preview      → SQL the /clear endpoint would execute
//   POST /generate           → diff preview (no writes)
//   POST /setup              → create _ddb_internal_kv + _db_migrations
//   POST /apply-diff         → apply approved migrations; advances $settings
//   POST /apply-custom       → run arbitrary named SQL (data-only); $settings unchanged
//   POST /clear              → drop every user table + teenybase metadata

import {
  Hono,
  $DatabaseRawImpl,
  InternalKV,
  MigrationHelperRaw,
  generateMigrations,
  jsonStringify,
} from './teenybase_lib_0.0.15.js'
import { renderMigrateUI } from './migrate_ui.html.js'

// ─── Helpers ───────────────────────────────────────────────────────────────

// Quote a SQLite identifier safely, escaping embedded `"`.
function q(identifier) {
  return '"' + String(identifier).replace(/"/g, '""') + '"'
}

// Strip fields teenybase auto-manages (`version`, `'//'`). validateSettingsChange
// rejects manually-set `version`, so we strip before passing into generateMigrations.
function stripManagedFields(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg
  const { version, '//': _meta, ...clean } = cfg
  return clean
}

// Drift-guard compare for the auto-migration apply path — name + sql only.
function migrationsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.name !== b[i]?.name || a[i]?.sql !== b[i]?.sql) return false
  }
  return true
}

// Admin-route middleware. Enforces (in order):
// Sec-Fetch-Site (CSRF — Basic auth is auto-sent on credentialed cross-origin
// requests so this is load-bearing; missing header = non-browser, allowed),
// D1 binding present (except the HTML page), HTTP Basic auth.
function createAdminGate(user, password) {
  const expected = 'Basic ' + btoa(`${user}:${password}`)
  return async function adminGate(c, next) {
    const sfs = c.req.header('sec-fetch-site')
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
      return c.json({ error: 'Cross-origin admin requests rejected (CSRF protection).' }, 403)
    }
    if (!c.env.TEENY_PRIMARY_DB && c.req.path !== '/_teeny/migrate') {
      return c.json({ error: 'D1 binding TEENY_PRIMARY_DB is not configured. Settings → Bindings → Add D1 database.' }, 500)
    }
    if ((c.req.header('authorization') || '') !== expected) {
      return new Response('Authentication required', {
        status: 401,
        headers: { 'www-authenticate': 'Basic realm="Teeny Migrations", charset="UTF-8"' },
      })
    }
    return next()
  }
}

// Build the SQL for /clear. Drops all non-system tables except D1 internals.
// `teenybaseInternal` is the set of underscore-prefixed names teenybase owns
// (kv + migrations tables) — whitelisted through to the drop list. Other
// _-prefixed tables (e.g. D1's _cf_KV) are skipped — D1's authorizer rejects
// their DROP with SQLITE_AUTH.
async function buildClearSql(d1, teenybaseInternal) {
  const internal = new Set(teenybaseInternal)
  const rows = await d1
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
  const allTables = (rows?.results ?? []).map(r => r.name)
  const names = allTables.filter(n => !n.startsWith('_') || internal.has(n))
  const skipped = allTables.filter(n => n.startsWith('_') && !internal.has(n))
  const stmts = names.map(n => `DROP TABLE IF EXISTS ${q(n)}`)
  const sql = stmts.length
    ? 'PRAGMA foreign_keys = OFF;\n' + stmts.join(';\n') + ';\nPRAGMA foreign_keys = ON;'
    : '-- No tables to drop.'
  return { names, stmts, sql, skipped }
}

// ─── Admin sub-app ─────────────────────────────────────────────────────────

export function createMigrateAdmin({ config, user = 'admin', password }) {
  const app = new Hono()
  app.use('*', createAdminGate(user, password))

  const getAdminDb = (c) => {
    const db = new $DatabaseRawImpl(c.env.TEENY_PRIMARY_DB)
    db.auth.superadmin = true
    const kv = new InternalKV(db, config._kvTableName)
    const helper = new MigrationHelperRaw(db, kv)
    return { db, kv, helper }
  }
  const getAppliedSettings = async (c) => {
    const { helper } = getAdminDb(c)
    return (await helper.dbSettings().catch(() => null)) ?? undefined
  }
  const internalTables = (c) => {
    const { kv, helper } = getAdminDb(c)
    return [kv.tableName, helper.tableName]
  }

  app.get('/', async (c) => {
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

  app.get('/status', async (c) => {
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
      // Drift baseline: client echoes this back on apply-diff to detect concurrent applies.
      applied,
    })
  })

  app.get('/applied-config', async (c) => {
    const applied = await getAppliedSettings(c)
    if (!applied) return c.json({ config: null })
    return c.json({ config: stripManagedFields(applied) })
  })

  app.get('/history', async (c) => {
    const { helper } = getAdminDb(c)
    try {
      const migrations = await helper.list()
      return c.json({ migrations })
    } catch (e) {
      return c.json({ error: String(e?.message ?? e), migrations: [] }, 500)
    }
  })

  app.get('/clear-preview', async (c) => {
    return c.json(await buildClearSql(c.env.TEENY_PRIMARY_DB, internalTables(c)))
  })

  // Preview only. Baseline = current applied config (fresh DB → full-create migrations).
  app.post('/generate', async (c) => {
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
  app.post('/setup', async (c) => {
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
  //   1. Auto migrations   — isCustom:false, approvedMigrations = what /generate returned.
  //   2. Custom SQL        — isCustom:true, approvedMigrations = [{name, sql}] user edited.
  //   3. Mark as applied   — isCustom:true, approvedMigrations = [] (no SQL, just advance $settings).
  // `baselineApplied` drift-check guards all three.
  app.post('/apply-diff', async (c) => {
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

  app.post('/apply-custom', async (c) => {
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

  app.post('/clear', async (c) => {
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

  return app
}
