// Migration admin sub-app. Mount into your worker with:
//
//   import { createMigrateAdmin } from './migrate_admin.js'
//   app.route('/_teeny/migrate', createMigrateAdmin({ config, password: 'hunter2' }))
//
// Routes (all HTTP Basic auth + CSRF + D1-binding gated):
//   GET  /                   → HTML admin page
//   GET  /status             → metadata tables + applied config + version + nextIndex
//   GET  /history            → rows from _db_migrations
//   GET  /clear-preview      → SQL the /clear endpoint would execute
//   GET  /setup-preview      → infra migration entries /setup would record
//   POST /generate           → diff preview (no writes)
//   POST /setup              → create _ddb_internal_kv + _db_migrations
//   POST /apply              → run migrations + advance $settings (auto / custom / mark-applied — see handler)
//   POST /clear              → drop every user table + teenybase metadata

import {
  Hono,
  $DatabaseRawImpl,
  InternalKV,
  InternalIdentities,
  MigrationHelperRaw,
  USER_MIGRATION_START,
  generateMigrations,
  hasIdentitiesExtension,
  nextUserIndex,
} from './teenybase_lib_0.0.15.js'
import { renderMigrateUI } from './migrate_ui.html.js'

// ─── Helpers ───────────────────────────────────────────────────────────────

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
  const stmts = names.map(n => `DROP TABLE IF EXISTS "${n}"`)
  const sql = stmts.length
    ? 'PRAGMA foreign_keys = OFF;\n' + stmts.join(';\n') + ';\nPRAGMA foreign_keys = ON;'
    : '-- No tables to drop.'
  return { names, stmts, sql, skipped }
}

// ─── Admin sub-app ─────────────────────────────────────────────────────────

export function createMigrateAdmin({ config, user = 'admin', password }) {
  const app = new Hono()
  app.use('*', createAdminGate(user, password))

  // Memoized per-request via Hono's c.set/c.get. Several handlers (/status, /apply,
  // /setup) reach into this from multiple places; constructing fresh instances every
  // time is pure waste, and sharing the same db.auth across a request avoids subtle
  // divergence if any handler mutates it.
  const getAdminDb = (c) => {
    const cached = c.get('adminDb')
    if (cached) return cached
    const db = new $DatabaseRawImpl(c.env.TEENY_PRIMARY_DB)
    db.auth.superadmin = true
    const kv = new InternalKV(db, config._kvTableName)
    const identities = hasIdentitiesExtension(config) ? new InternalIdentities(db) : null
    const helper = new MigrationHelperRaw(db, kv)
    const adminDb = { db, kv, identities, helper }
    c.set('adminDb', adminDb)
    return adminDb
  }
  // Returns {settings, version} in a single batch read. Both pieces are needed for
  // every admin flow (settings for drift/diff, version as CAS token for apply).
  const getDbState = async (c) => {
    const { helper } = getAdminDb(c)
    return await helper.dbSettings().catch(() => ({ settings: undefined, version: null }))
  }
  const internalTables = (c) => {
    const { kv, identities, helper } = getAdminDb(c)
    return [kv.tableName, helper.tableName, ...(identities ? [identities.tableName] : [])]
  }

  app.get('/', async (c) => {
    // applied (from D1) drives editor pre-fill; imported (from config.js) is for "Sync from config.js".
    const { settings: applied } = await getDbState(c)
    const { kv, helper } = getAdminDb(c)
    const data = {
      applied: applied ?? null,
      imported: config,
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
    let nextIndex = USER_MIGRATION_START

    try {
      await c.env.TEENY_PRIMARY_DB.prepare(`SELECT 1 FROM "${kvTable}" LIMIT 1`).first()
      kvReady = true
    } catch { /* table missing */ }

    try {
      // maxIdx looks only at user-band NNNNN_ rows (>= 10000) so infra entries
      // don't skew the next-user-index.
      const row = await c.env.TEENY_PRIMARY_DB
        .prepare(
          `SELECT
             COUNT(*) AS n,
             (SELECT MAX(CAST(substr(name,1,5) AS INTEGER)) FROM "${migrationsTable}"
                WHERE name GLOB '[0-9][0-9][0-9][0-9][0-9]_*'
                  AND CAST(substr(name,1,5) AS INTEGER) >= ${USER_MIGRATION_START}) AS maxIdx
           FROM "${migrationsTable}"`,
        )
        .first()
      migrationsReady = true
      appliedCount = Number(row?.n ?? 0)
      if (row?.maxIdx != null && Number.isFinite(Number(row.maxIdx))) nextIndex = Number(row.maxIdx) + 1
    } catch { /* table missing */ }

    // "not-applied" = DB has never been bootstrapped from any config.
    let configSync = 'not-applied'
    let applied = null
    let version = null
    if (kvReady && migrationsReady) {
      const state = await getDbState(c)
      applied = state.settings ?? null
      version = state.version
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
      nextIndex,
      configSync,
      applied,
      // CAS token: client echoes this back as baselineVersion on /apply so the
      // transaction's CAS SQL aborts if another apply bumped the version.
      version,
    })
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

  // Preview only. Server derives startIndex from _db_migrations so preview names match
  // what /apply would write.
  app.post('/generate', async (c) => {
    let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
    const next = body?.config
    if (!next || typeof next !== 'object') return c.json({ error: 'Request body must be { config }' }, 400)

    const { helper } = getAdminDb(c)
    try {
      const startIndex = nextUserIndex(await helper.list())
      const { settings: prev, version } = await getDbState(c)
      const { migrations, extraLogs, changes } = generateMigrations(next, prev, startIndex)
      // `version` is the CAS token the client will echo back as baselineVersion on /apply.
      return c.json({ migrations, extraLogs, changes, applied: prev ?? null, version, startIndex })
    } catch (e) {
      return c.json({ error: String(e?.message ?? e) }, 400)
    }
  })

  // Pure preview — returns the infra entries /setup would record (kv + identities,
  // not _db_migrations itself which is un-logged bootstrap). Uses previewEntry() so
  // the displayed SQL is the exact same triple the runtime writes.
  app.get('/setup-preview', async (c) => {
    const { kv, identities } = getAdminDb(c)
    const entries = [kv.previewEntry(0), identities?.previewEntry(0) ?? null]
      .filter(e => e && typeof e === 'object')
    return c.json({ entries })
  })

  // Idempotent. Creates kv/migrations/identities infra tables and records kv+identities
  // as migration rows in _db_migrations (so sort-and-replay from the log reproduces
  // them). Mirrors $Database.setup() in core. Retry-safe via CREATE IF NOT EXISTS +
  // transactional apply.
  app.post('/setup', async (c) => {
    const { kv, identities, helper } = getAdminDb(c)
    // Thunk form so sync throws and async rejections both land in the same .catch.
    const tag = (source, thunk) => Promise.resolve().then(thunk).catch(e => {
      const err = e instanceof Error ? e : new Error(String(e))
      err.message = `[setup:${source}] ${err.message}`
      throw err
    })
    try {
      const results = await Promise.all([
        tag('kv', () => kv.setup(0)),
        tag('identities', () => identities?.setup(0) ?? null),
        tag('migrationHelper', () => helper.setup(0)),
      ])
      const infraEntries = results.filter(r => r && typeof r === 'object' && 'sql' in r)
      if (infraEntries.length) {
        try {
          await helper.apply(infraEntries)
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          throw new Error(`[setup:record-infra] Infra tables created but recording into _db_migrations failed: ${msg}. Retry Setup — idempotent.`)
        }
      }
      return c.json({ ok: true, message: 'Metadata tables ready.' })
    } catch (e) {
      return c.json({ error: String(e?.message ?? e) }, 500)
    }
  })

  // Single apply endpoint. Three caller intents selected by body shape:
  //   1. Auto migrations: {config, baselineVersion}  → server computes migrations from diff, writes config as $settings.
  //   2. Custom SQL:      {config, customSql, customName, baselineVersion}
  //                                                   → server runs [{name: customName, sql: customSql}] as one entry.
  //   3. Mark as applied: {config, markAsApplied:true, baselineVersion}
  //                                                   → no SQL runs, just bumps $settings_version.
  // Concurrency: MigrationHelperRaw.apply's batch prepends a CAS statement against
  // $settings_version; if baselineVersion doesn't match the current counter, SQLite's
  // malformed-JSON error aborts the whole batch → we catch and return 409 DRIFT.
  app.post('/apply', async (c) => {
    let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
    const next = body?.config
    if (!next || typeof next !== 'object') return c.json({ error: 'Request body must be { config, customSql?, customName?, markAsApplied?, baselineVersion }' }, 400)
    const customSql = typeof body?.customSql === 'string' ? body.customSql.trim() : null
    const customName = typeof body?.customName === 'string' ? body.customName.trim() : null
    const markAsApplied = body?.markAsApplied === true
    // baselineVersion must be explicitly sent (null on fresh DB, or the integer returned from /status).
    if (!body || !('baselineVersion' in body)) return c.json({ error: 'baselineVersion is required (fetch /status first; send its .version field, or null on a fresh DB)' }, 400)
    const baselineVersion = body.baselineVersion
    if (baselineVersion !== null && typeof baselineVersion !== 'number') return c.json({ error: 'baselineVersion must be a number or null' }, 400)

    if (customSql && !customName) return c.json({ error: 'customName is required when customSql is present' }, 400)
    if (markAsApplied && customSql) return c.json({ error: 'markAsApplied and customSql are mutually exclusive' }, 400)
    // Infra slots 00000–09999 are off-limits for user-submitted migrations.
    if (customName) {
      const m = customName.match(/^(\d{5})_.+\.sql$/i)
      if (!m) return c.json({ error: 'customName must match NNNNN_name.sql (5-digit prefix, ends in .sql)' }, 400)
      if (parseInt(m[1], 10) < USER_MIGRATION_START) return c.json({ error: `customName prefix < ${USER_MIGRATION_START} is reserved for infra migrations` }, 400)
    }

    const { helper } = getAdminDb(c)
    try {
      let migrations = []
      if (customSql) {
        migrations = [{ name: customName, sql: customSql }]
      } else if (!markAsApplied) {
        // Auto path: generate from config diff. Needs current applied (as diff baseline)
        // and the migrations log (for next-index).
        const [{ settings: prev }, last] = await Promise.all([
          helper.dbSettings().catch(() => ({ settings: undefined })),
          helper.list(),
        ])
        migrations = generateMigrations(next, prev, nextUserIndex(last)).migrations
      }

      // Stamp the version the apply batch will commit so `$settings.version` and
      // `$settings_version` land in sync. apply enforces this invariant.
      const nextStamped = {...next, version: (baselineVersion ?? -1) + 1}
      let applied
      try {
        applied = await helper.apply(migrations, nextStamped, baselineVersion)
      } catch (e) {
        // D1 wraps SQLite errors — the actionable text lives in `.cause.message`
        // (e.g. "near 'FOO': syntax error"). `.message` alone is often just "D1_ERROR".
        const detail = e?.cause?.message || e?.errorMessage || e?.message || String(e)
        if (detail.includes('malformed JSON') || detail.includes('version_conflict')) {
          return c.json({
            error: 'Database state changed since preview was generated (another apply ran). Refresh and try again.',
            code: 'DRIFT',
          }, 409)
        }
        return c.json({ error: detail }, 400)
      }
      // Client compares `version` to the `baselineVersion` it sent. Any advance
      // means D1 is ahead of the bundled config.js and the user needs to paste
      // the new JSON into their worker — even on data-only migrations where
      // config content didn't change.
      return c.json({ applied, version: nextStamped.version })
    } catch (e) {
      const detail = e?.cause?.message || e?.errorMessage || e?.message || String(e)
      return c.json({ error: detail }, 400)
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
