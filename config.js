// User-facing configuration. Paste this file verbatim into the CF dashboard.
// Edit freely — the migration UI will help you turn edits into SQL migrations.

export const config = {
  appUrl: 'https://your-worker.example.workers.dev',
  jwtSecret: 'change-me-to-a-long-random-string',
  tables: [
    {
      name: 'users',
      autoSetUid: true,
      fields: [
        { name: 'id', sqlType: 'text', type: 'text', usage: 'record_uid', primary: true, notNull: true, noUpdate: true },
        { name: 'email', sqlType: 'text', type: 'email', notNull: true, unique: true },
        { name: 'passwordHash', sqlType: 'text', type: 'text', notNull: true },
        { name: 'role', sqlType: 'text', type: 'text', notNull: true, default: { l: 'user' } },
        { name: 'created', sqlType: 'timestamp', type: 'date', usage: 'record_created', default: { q: 'CURRENT_TIMESTAMP' }, noInsert: true, noUpdate: true },
        { name: 'updated', sqlType: 'timestamp', type: 'date', usage: 'record_updated', default: { q: 'CURRENT_TIMESTAMP' }, noInsert: true, noUpdate: true },
      ],
      extensions: [
        {
          name: 'auth',
          passwordType: 'sha256',
          passwordCurrentSuffix: 'Current',
          passwordConfirmSuffix: 'Confirm',
          jwtSecret: '$JWT_SECRET',
          jwtTokenDuration: 10800,
          maxTokenRefresh: 4,
        },
        {
          name: 'rules',
          listRule: 'auth.role == "admin"',
          viewRule: 'auth.id == id | auth.role == "admin"',
          createRule: 'auth.id == null & role == "user"',
          updateRule: 'auth.id == id | auth.role == "admin"',
          deleteRule: 'auth.role == "admin"',
        },
      ],
    },
    {
      name: 'notes',
      autoSetUid: true,
      fields: [
        { name: 'id', sqlType: 'text', type: 'text', usage: 'record_uid', primary: true, notNull: true, noUpdate: true },
        { name: 'userId', sqlType: 'text', type: 'text', notNull: true },
        { name: 'title', sqlType: 'text', type: 'text', notNull: true },
        { name: 'body', sqlType: 'text', type: 'text' },
        { name: 'created', sqlType: 'timestamp', type: 'date', usage: 'record_created', default: { q: 'CURRENT_TIMESTAMP' }, noInsert: true, noUpdate: true },
        { name: 'updated', sqlType: 'timestamp', type: 'date', usage: 'record_updated', default: { q: 'CURRENT_TIMESTAMP' }, noInsert: true, noUpdate: true },
      ],
      extensions: [
        {
          name: 'rules',
          listRule: 'auth.id == userId | auth.role == "admin"',
          viewRule: 'auth.id == userId | auth.role == "admin"',
          createRule: 'auth.id != null & userId == auth.id',
          updateRule: 'auth.id == userId',
          deleteRule: 'auth.id == userId | auth.role == "admin"',
        },
      ],
    },
  ],
}
