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
} from './teenybase_lib_0.0.15.js'
import { config } from './config.js'
import { MIGRATE_UI_HTML } from './migrate_ui.html.js'

// HTTP Basic auth credentials.
// NOTE: ASCII only — btoa() throws on non-Latin-1 chars. If you need non-ASCII,
// pre-encode the whole `Basic <base64>` string or switch to a different auth scheme.
const MIGRATE_UI_USER = 'admin'
const MIGRATE_UI_PASSWORD = 'change-me'
const DEFAULT_PASSWORD = 'change-me'  // sentinel so we can detect "never edited"

// Shared gate for every admin route. Checks, in order:
//   1. Password wasn't left at the default (refuse to serve until edited).
//   2. D1 binding is present — except for GET /_teeny/migrate itself, which is
//      the HTML page that tells the user how to fix missing bindings.
//   3. Cross-origin POST guard (CSRF). Basic auth is auto-sent by browsers on
//      credentialed cross-origin requests, so without this check an attacker
//      page could trigger destructive admin actions.
//   4. HTTP Basic auth matches MIGRATE_UI_USER / MIGRATE_UI_PASSWORD.
async function adminGate(c, next) {
  if (MIGRATE_UI_PASSWORD === DEFAULT_PASSWORD) {
    return c.html(
      '<!doctype html><meta charset=utf-8><title>Admin locked</title>' +
      '<style>body{font:15px/1.5 system-ui;max-width:560px;margin:80px auto;padding:0 20px;background:#0c0d11;color:#e5e7eb}h1{color:#ff8a3d}</style>' +
      '<h1>Admin UI locked</h1>' +
      '<p>Edit <code>MIGRATE_UI_PASSWORD</code> in <code>worker.js</code> to something other than the default before using the admin UI.</p>',
      503,
    )
  }
  if (!c.env.TEENY_PRIMARY_DB && c.req.path !== '/_teeny/migrate') {
    return c.json({ error: 'D1 binding TEENY_PRIMARY_DB is not configured. Settings → Bindings → Add D1 database.' }, 500)
  }
  // CSRF: reject requests whose browser-set Sec-Fetch-Site header indicates
  // cross-origin or cross-site. Sec-Fetch-Site is sent by all modern browsers
  // and cannot be forged from JS. Missing header → likely non-browser (curl,
  // local dev) → allow. `none` is top-level navigation (opening /_teeny/migrate
  // directly) → allow.
  const sfs = c.req.header('sec-fetch-site')
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
    return c.json({ error: 'Cross-origin admin requests rejected (CSRF protection).' }, 403)
  }
  const header = c.req.header('authorization') || ''
  const expected = 'Basic ' + btoa(`${MIGRATE_UI_USER}:${MIGRATE_UI_PASSWORD}`)
  if (header !== expected) {
    return new Response('Authentication required', {
      status: 401,
      headers: { 'www-authenticate': 'Basic realm="Teeny Migrations", charset="UTF-8"' },
    })
  }
  return next()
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
  // Admin routes use their own $DatabaseRawImpl (see getAdminDb) and don't
  // need the user-facing $Database. Skipping here means a typo in config.js
  // only breaks /api/* routes — the admin UI stays reachable to fix it.
  if (c.req.path.startsWith('/_teeny/migrate')) return null
  const db = new $Database(c, config, c.env.TEENY_PRIMARY_DB)
  db.extensions.push(new OpenApiExtension(db, true))
  db.extensions.push(new PocketUIExtension(db))
  return db
}, undefined, { logger: false, cors: true })

app.use('/_teeny/migrate', adminGate)
app.use('/_teeny/migrate/*', adminGate)

// Read what has actually been applied to D1 (from the internal KV table's
// $settings row). Returns undefined on a fresh DB — generateMigrations treats
// that as "create everything", matching the CLI's initial-deploy behavior.
async function getAppliedSettings(c) {
  const { helper } = getAdminDb(c)
  return (await helper.dbSettings().catch(() => null)) ?? undefined
}

// Remove the fields teenybase auto-manages during apply — `version` (bumped
// by generateMigrations) and `'//'` (comment it injects). validateSettingsChange
// rejects manually-set `version`, so we must strip before passing user input
// (editor content) into generateMigrations. Also used when pre-filling the
// editor so users never see these fields in the first place.
function stripManagedFields(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg
  const { version, '//': _meta, ...clean } = cfg
  return clean
}

// Safely wrap a SQLite identifier in double quotes, escaping any embedded quote.
// Teenybase's zod already restricts config-declared names to [A-Za-z_][A-Za-z0-9_]*,
// but sqlite_master may surface externally-created tables with exotic names, and
// kv.tableName / helper.tableName are constructor args (could be customized).
function q(identifier) {
  return '"' + String(identifier).replace(/"/g, '""') + '"'
}

// Drift token: count of apply() calls, derived from `$settings_<ts>` KV rows.
// See /status endpoint for why not `$settings.version`. Returns 0 when the
// KV table doesn't exist yet (fresh DB).
async function getApplyCount(c) {
  const { kv } = getAdminDb(c)
  try {
    const row = await c.env.TEENY_PRIMARY_DB
      .prepare(`SELECT COUNT(*) AS n FROM ${q(kv.tableName)} WHERE key GLOB '$settings_[0-9]*'`)
      .first()
    return Number(row?.n ?? 0)
  } catch {
    return 0
  }
}

// Field-by-field compare of two migration arrays. Only `name` + `sql` matter
// semantically — metadata fields could differ harmlessly. Explicit loop avoids
// JSON.stringify key-order footguns.
function migrationsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.name !== b[i]?.name || a[i]?.sql !== b[i]?.sql) return false
  }
  return true
}

// Returns the currently-applied config, stripped of the fields teenybase
// auto-manages (`version`, `'//'` comment) so it's drop-in ready to replace
// the object in the user's worker-side config.js.
app.get('/_teeny/migrate/applied-config', async (c) => {
  const applied = await getAppliedSettings(c)
  if (!applied) return c.json({ config: null })
  return c.json({ config: stripManagedFields(applied) })
})

app.get('/_teeny/migrate', async (c) => {
  // `applied` drives editor pre-fill and sync detection; `imported` is what
  // worker.js's config.js declares — used by the "Sync from config.js" button.
  // Both are stripped of auto-managed fields so the editor never shows version/'//'
  // (and the user never tries to re-submit them, which validateSettingsChange rejects).
  const applied = await getAppliedSettings(c)
  const { kv, helper } = getAdminDb(c)
  const data = {
    applied: applied ? stripManagedFields(applied) : null,
    imported: stripManagedFields(config),
    tables: { kv: kv.tableName, migrations: helper.tableName },
  }
  // Function replacer: `$` sequences in user config (e.g. "$&", "$1") would otherwise
  // be interpreted by String.prototype.replace semantics. `<` → \u003c prevents a
  // user-config string like "</script>" from breaking out of the inline <script>
  // block. U+2028/U+2029 → escape prevents them (valid JSON, invalid JS line term)
  // from breaking the inline <script> parse.
  const injected = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  const html = MIGRATE_UI_HTML.replace('__CONFIG_DATA__', () => injected)
  return c.html(html, 200, {
    // Clickjacking + defense-in-depth CSP. Inline <script> / <style> are needed
    // because the entire UI ships as one HTML blob; tighten if that ever changes.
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

// Status: metadata-table presence + applied count + next index + config sync.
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
    // `lastName` is the most recently applied migration (for display).
    // `maxIdx` looks only at auto-generated (4-digit-prefixed) migrations so a
    // custom SQL entry like `my_fix.sql` can't corrupt the next-index calculation.
    // MAX() on alphabetical names would also break at 10000+, so we cast to INTEGER.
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

  // Config sync: does the imported config (worker's config.js) match what's applied to D1?
  // "not-applied" = DB has never been bootstrapped from any config.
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

  // applyCount is our drift token: MigrationHelperRaw.apply() inserts a fresh
  // `$settings_<Date.now()>` KV row on every call, so counting those rows
  // gives a monotonic "number of applies" that advances for every path
  // (auto-migrate, custom SQL, mark-applied). Can't use `$settings.version`
  // because core's validateSettingsChange.ts:27 pins it at 0 (see
  // packages/teenybase/plans/validate-settings-version-bug.md).
  let applyCount = 0
  if (kvReady) {
    try {
      const row = await c.env.TEENY_PRIMARY_DB
        .prepare(`SELECT COUNT(*) AS n FROM "${kvTable}" WHERE key GLOB '$settings_[0-9]*'`)
        .first()
      applyCount = Number(row?.n ?? 0)
    } catch { /* table missing */ }
  }

  return c.json({
    setup: { kv: kvReady, migrations: migrationsReady },
    appliedCount,
    lastName,
    nextIndex,
    configSync,
    applyCount,
  })
})

// Preview only. Baseline is whatever's applied to D1 (not the imported config),
// so first-time deploys correctly show full-create migrations. Returns the
// applyCount the client echoes back on /apply-diff for drift detection.
app.post('/_teeny/migrate/generate', async (c) => {
  let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const next = body?.config
  if (!next || typeof next !== 'object') return c.json({ error: 'Request body must be { config, startIndex? }' }, 400)
  const startIndex = Number.isFinite(body?.startIndex) ? Math.max(0, body.startIndex | 0) : 0

  try {
    const prev = await getAppliedSettings(c)
    const { migrations, extraLogs, changes } = generateMigrations(stripManagedFields(next), prev, startIndex)
    return c.json({
      migrations, extraLogs, changes,
      // Snapshot of the apply counter the client echoes back on apply-diff.
      // If it changed between preview and apply, someone else applied → DRIFT.
      applyCount: await getApplyCount(c),
    })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

// Setup — creates the metadata tables whose names come from InternalKV /
// MigrationHelperRaw defaults (not hardcoded here). Idempotent.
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
//                           Server trusts user's migrations; only applyCount drift check applies.
//   3. Mark config.js as applied — isCustom:true, approvedMigrations = [].
//                           No SQL runs; $settings advances to match the edited config.
//                           Use when D1 already matches config.js (post manual SQL, backup restore, etc).
//
// In ALL patterns: `applyCount` (from /generate or /status) is compared to a
// fresh read. If the count advanced, someone else applied between preview and
// apply → DRIFT.
app.post('/_teeny/migrate/apply-diff', async (c) => {
  let body; try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const next = body?.config
  if (!next || typeof next !== 'object') return c.json({ error: 'Request body must be { config, approvedMigrations, startIndex?, isCustom?, applyCount? }' }, 400)
  const startIndex = Number.isFinite(body?.startIndex) ? Math.max(0, body.startIndex | 0) : 0
  const approved = Array.isArray(body?.approvedMigrations) ? body.approvedMigrations : null
  if (!approved) return c.json({ error: 'approvedMigrations array is required (send the migrations the user confirmed; empty array marks config as applied without running any SQL)' }, 400)
  const isCustom = body?.isCustom === true
  const clientApplyCount = (typeof body?.applyCount === 'number') ? body.applyCount : null

  const { helper } = getAdminDb(c)
  try {
    // Drift: applyCount (count of `$settings_<ts>` KV rows) advances by 1 on every
    // apply() call — including mark-applied. If it's shifted since the client got
    // its baseline, someone else applied in between. Applies to all three call patterns.
    const serverApplyCount = await getApplyCount(c)
    if (clientApplyCount !== null && serverApplyCount !== clientApplyCount) {
      return c.json({
        error: 'Database state changed since preview was generated (another apply ran). Click Generate preview again.',
        code: 'DRIFT',
      }, 409)
    }

    const prev = (await helper.dbSettings().catch(() => null)) ?? undefined
    const { migrations, extraLogs, changes, config: resolvedNext } = generateMigrations(stripManagedFields(next), prev, startIndex)
    // resolvedNext is null when the stripped edited config equals prev — no change
    // to record. Tell the client so the UI can suppress the "update config.js" prompt.
    if (!resolvedNext) {
      return c.json({ applied: [], migrations: [], changes: null, extraLogs: extraLogs ?? [], note: 'Already in sync.', alreadyInSync: true })
    }

    // Non-custom path: second drift check — approvedMigrations must match the recompute.
    // Custom path skips this (user explicitly edited the SQL).
    if (!isCustom && !migrationsEqual(approved, migrations)) {
      return c.json({
        error: 'Preview SQL no longer matches. Click Generate preview again.',
        code: 'DRIFT',
      }, 409)
    }

    const applied = await helper.apply(approved, resolvedNext)
    return c.json({ applied, migrations: approved, changes, extraLogs })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

// Wipes user-owned tables. Excludes:
//   - sqlite_* system tables
//   - other _-prefixed tables (D1 internals like _cf_KV would fail with SQLITE_AUTH if dropped)
// Teenybase's own metadata tables (kv + migrations) are whitelisted via the
// helper/kv instances — single source of truth, so renames upstream propagate.
async function buildClearSql(c) {
  const { kv, helper } = getAdminDb(c)
  const teenybaseInternal = new Set([kv.tableName, helper.tableName])
  const rows = await c.env.TEENY_PRIMARY_DB
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
  const allTables = (rows?.results ?? []).map(r => r.name)
  const names = allTables.filter(n => !n.startsWith('_') || teenybaseInternal.has(n))
  const skipped = allTables.filter(n => n.startsWith('_') && !teenybaseInternal.has(n))
  const stmts = names.map(n => `DROP TABLE IF EXISTS ${q(n)}`)
  // Preview SQL includes the pragma wrapping the /clear endpoint actually runs,
  // so what the user confirms in the modal is what executes.
  const sql = stmts.length
    ? 'PRAGMA foreign_keys = OFF;\n' + stmts.join(';\n') + ';\nPRAGMA foreign_keys = ON;'
    : '-- No tables to drop.'
  return { names, stmts, sql, skipped }
}

app.get('/_teeny/migrate/clear-preview', async (c) => {
  const { names, sql, skipped } = await buildClearSql(c)
  return c.json({ names, sql, skipped })
})

app.post('/_teeny/migrate/clear', async (c) => {
  const { stmts } = await buildClearSql(c)
  if (!stmts.length) return c.json({ ok: true, dropped: 0, message: 'Nothing to drop.' })
  const db = c.env.TEENY_PRIMARY_DB
  // Tables are dropped in sqlite_master order — not topological — so user-table
  // FKs among each other would otherwise fail the drop. Disable FK enforcement
  // around the batch (matching teenybase core's table-rebuild pattern at
  // src/sql/schema/tableQueries.ts:185-193). Run one-at-a-time because D1's
  // authorizer rejects DDL inside batched transactions with SQLITE_AUTH.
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
    // Always restore, even on error, so the DB isn't left with FKs disabled.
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
  // Reject the `NNNN_…` shape — reserved for auto-generated migrations, so a
  // custom entry can't collide with a future Generate-preview index.
  if (/^\d{4}_/.test(name)) {
    return c.json({ error: 'Custom names cannot start with a 4-digit prefix (reserved for auto-generated migrations).' }, 400)
  }
  if (!sql) return c.json({ error: 'SQL body is empty' }, 400)

  const { helper } = getAdminDb(c)
  try {
    // Require a real applied baseline: writing the imported config as $settings
    // on a fresh DB would fool the drift-detector into saying "in sync" while
    // no tables exist. Force the user through a normal diff-apply first.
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
