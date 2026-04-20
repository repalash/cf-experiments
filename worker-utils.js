// Pure helpers for worker.js. Kept POC-local because each is small and teenybase
// doesn't export equivalents today (checked `packages/teenybase/src/**`).

// Safely wrap a SQLite identifier in double quotes, escaping any embedded `"`.
// Teenybase's zod already restricts config-declared names to [A-Za-z_][A-Za-z0-9_]*,
// but sqlite_master may surface externally-created tables with exotic names, and
// kv.tableName / helper.tableName are constructor args (could be customized).
export function q(identifier) {
  return '"' + String(identifier).replace(/"/g, '""') + '"'
}

// Remove the fields teenybase auto-manages during apply — `version` (bumped by
// generateMigrations) and `'//'` (comment it injects). validateSettingsChange
// rejects manually-set `version`, so we must strip before passing user input
// into generateMigrations. Also used when pre-filling the editor.
export function stripManagedFields(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg
  const { version, '//': _meta, ...clean } = cfg
  return clean
}

// Field-by-field compare of two migration arrays for the drift guard on the
// auto-migration apply path. Only `name` + `sql` are semantically meaningful —
// metadata fields could differ harmlessly. Explicit loop avoids JSON.stringify
// key-order footguns.
export function migrationsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.name !== b[i]?.name || a[i]?.sql !== b[i]?.sql) return false
  }
  return true
}

// Factory for the admin-route middleware. Returns a Hono middleware that:
//   1. Rejects cross-origin POSTs (CSRF) — Basic auth is auto-sent by browsers
//      on credentialed cross-origin requests, so this is load-bearing. The
//      Sec-Fetch-Site header is set by all modern browsers and cannot be forged
//      from JS. Missing header (curl/non-browser) → allow. `none` (top-level
//      navigation, i.e. opening /_teeny/migrate in a new tab) → allow.
//   2. Checks D1 binding (except the HTML page itself, which should still serve
//      so the user can see a "binding missing" message in the UI).
//   3. Enforces HTTP Basic auth against the supplied `user` / `password`.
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
