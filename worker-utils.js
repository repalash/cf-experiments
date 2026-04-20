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
