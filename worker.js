// Your worker entry. Customize the sample `/` route, the config.js import,
// and the admin password. Most users never need to touch migrate_admin.js.
//
// Routes mounted below:
//   /_teeny/migrate/*        → migration admin (see migrate_admin.js)
//   /api/v1/*                → teenybase REST API (auto)
//     /api/v1/table/{t}/...  → CRUD + auth
//     /api/v1/health         → health check
//     /api/v1/doc/ui         → Swagger UI (OpenApiExtension)
//     /api/v1/pocket/        → admin CRUD UI (PocketUIExtension)
//   /                        → the sample route below — replace with your UI

import {
  $Database,
  teenyHono,
  OpenApiExtension,
  PocketUIExtension,
} from './teenybase_lib_0.0.15.js'
import { config } from './config.js'
import { createMigrateAdmin } from './migrate_admin.js'

// HTTP Basic auth for the admin UI. Change before deploying. ASCII only.
const MIGRATE_UI_USER = 'admin'
const MIGRATE_UI_PASSWORD = 'password'

const app = teenyHono(async (c) => {
  // Skip $Database for admin routes — a config.js typo only breaks /api/*, admin UI stays up.
  if (c.req.path.startsWith('/_teeny/migrate')) return null
  const db = new $Database(c, config, c.env.TEENY_PRIMARY_DB)
  db.extensions.push(new OpenApiExtension(db, true))
  db.extensions.push(new PocketUIExtension(db))
  return db
}, undefined, { logger: false, cors: true })

app.route('/_teeny/migrate', createMigrateAdmin({
  config,
  user: MIGRATE_UI_USER,
  password: MIGRATE_UI_PASSWORD,
}))

// ─── Sample route ──────────────────────────────────────────────────────────
// Replace with your own homepage / UI. The teenybase $Database is already set
// on `c.get('$db')` by the middleware above. Call db.table(name).select(...),
// .insert(...), etc. — see packages/teenybase/docs/ for the full API, or the
// auto-mounted REST routes under /api/v1/table/{name}/.
app.get('/', async (c) => {
  const db = c.get('$db')
  let sample = null
  try {
    // Example: read a few rows from the first configured table.
    const firstTable = db.settings.tables[0]?.name
    if (firstTable) {
      const rows = await db.table(firstTable).select({ limit: 3 })
      sample = { table: firstTable, rows: rows ?? [] }
    }
  } catch (e) {
    sample = { note: 'Schema not set up yet. Visit /_teeny/migrate to initialize.', error: String(e?.message ?? e) }
  }
  return c.json({
    message: 'Hello from teenybase',
    tables: db.settings.tables.map(t => t.name),
    sample,
    links: {
      admin: '/_teeny/migrate',
      health: '/api/v1/health',
      swagger: '/api/v1/doc/ui',
    },
  })
})

export default app
