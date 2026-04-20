import { $Database, teenyHono, generateMigrations } from './teenybase_lib_0.0.15.js'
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

const app = teenyHono(async (c) => new $Database(c, config, c.env.TEENY_PRIMARY_DB), undefined, {
  logger: false,
  cors: true,
})

app.get('/_teeny/migrate', (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  const html = MIGRATE_UI_HTML.replace('__PREV_CONFIG__', JSON.stringify(config))
  return c.html(html)
})

// Best-effort lookup of the next migration index. Reads teenybase's _db_migrations
// table if it exists (populated when migrations are applied via the teenybase
// MigrationHelper). Returns { nextIndex, detected }. Falls back to 0 when the table
// doesn't exist or is empty — in which case the user sets the starting index manually.
app.get('/_teeny/migrate/last-index', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  try {
    const row = await c.env.TEENY_PRIMARY_DB
      .prepare('SELECT name FROM _db_migrations ORDER BY id DESC LIMIT 1')
      .first()
    if (!row || !row.name) return c.json({ nextIndex: 0, detected: false })
    const prefix = String(row.name).split('_')[0]
    const n = parseInt(prefix, 10)
    if (!Number.isFinite(n)) return c.json({ nextIndex: 0, detected: false })
    return c.json({ nextIndex: n + 1, detected: true, lastName: row.name })
  } catch {
    return c.json({ nextIndex: 0, detected: false })
  }
})

app.post('/_teeny/migrate/generate', async (c) => {
  const fail = requireBasicAuth(c); if (fail) return fail
  let body
  try { body = await c.req.json() }
  catch { return c.json({ error: 'Invalid JSON body' }, 400) }

  const next = body?.config
  if (!next || typeof next !== 'object') {
    return c.json({ error: 'Request body must be { config: <DatabaseSettings> }' }, 400)
  }
  const startIndex = Number.isFinite(body?.startIndex) ? Math.max(0, body.startIndex | 0) : 0

  try {
    const { migrations, extraLogs, changes } = generateMigrations(next, config, startIndex)
    return c.json({ migrations, extraLogs, changes })
  } catch (e) {
    return c.json({ error: String(e?.message ?? e) }, 400)
  }
})

export default app
