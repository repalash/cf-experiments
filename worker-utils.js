// Pure helpers for worker.js.

// Quote a SQLite identifier safely, escaping embedded `"`.
export function q(identifier) {
  return '"' + String(identifier).replace(/"/g, '""') + '"'
}

// Strip fields teenybase auto-manages (`version`, `'//'` comment).
// validateSettingsChange rejects manually-set `version`, so we strip before
// passing user input into generateMigrations.
export function stripManagedFields(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg
  const { version, '//': _meta, ...clean } = cfg
  return clean
}

// Drift-guard compare for the auto-migration apply path. Only name + sql matter.
export function migrationsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.name !== b[i]?.name || a[i]?.sql !== b[i]?.sql) return false
  }
  return true
}

// Admin-route middleware factory. Enforces (in order):
// Sec-Fetch-Site (CSRF — Basic auth is auto-sent on credentialed cross-origin
// requests so this is load-bearing; missing header = non-browser, allowed),
// D1 binding present (except the HTML page), HTTP Basic auth.
export function createAdminGate(user, password) {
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
// _-prefixed tables (e.g. D1's _cf_KV) are skipped — the authorizer would
// reject their DROP with SQLITE_AUTH.
export async function buildClearSql(d1, teenybaseInternal) {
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
