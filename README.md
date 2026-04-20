# cf-ui-sample

A teenybase-powered Cloudflare Worker you can deploy **entirely from the Cloudflare dashboard** — no wrangler, no Node, no build step. Download this folder, upload its contents in the dashboard editor, bind a D1 database, add one secret, done.

You get:
- A working teenybase API with `users` + `notes` tables and JWT auth.
- A password-gated migration admin page at `/_teeny/migrate` that runs the teenybase CLI's core workflow in your browser: diff your config against the running schema, apply migrations to D1, run ad-hoc SQL, all tracked in `_db_migrations`.

## Files in this folder

| File                           | Upload?   | Role                                                          |
|--------------------------------|-----------|---------------------------------------------------------------|
| `worker.js`                    | yes       | Entry point.                                                  |
| `config.js`                    | yes       | Your database settings. Edit freely.                          |
| `teenybase_lib_<ver>.js`       | yes       | Bundled teenybase runtime. Version is in the filename.        |
| `migrate_ui.html.js`           | yes       | Migration admin UI (HTML inside an ES module template literal).|
| `teenybase_lib_<ver>.js.map`   | no        | Sourcemap for debugging. ~2 MB — would exceed free-tier size. |
| `migrations/*.sql`             | optional  | Reference / version control only. The UI applies migrations directly to D1; you don't need to paste these into the D1 Console manually. Delete the folder if you don't want it. |

Before uploading, delete `teenybase_lib_*.js.map` (or hand-pick the files you drag in).

## Step-by-step

### 1. Create the Worker
- **Workers & Pages → Create → Create Worker.** Use the **Hello world** template, skip the git repo option, name it, deploy.

### 2. Add the D1 binding
- **Settings → Bindings → Add Binding → D1 database.**
  - Variable name: **`TEENY_PRIMARY_DB`**
  - D1 database: pick an existing one, or type a new name and press Enter to create.

### 3. Upload the code
- From the worker's overview, click **Edit code**.
- In the left file panel, drag and drop every file from this folder (skip `teenybase_lib_*.js.map`).

### 4. Set the admin password
At the top of `worker.js` in the editor:
```js
const MIGRATE_UI_PASSWORD = 'change-me'
```
Change it. This is the sole gate on the `/_teeny/migrate*` routes — HTTP Basic auth, username `admin`.

### 5. Deploy
Click **Save and deploy**.

### 6. Open the admin UI
Visit `<your-worker-url>/_teeny/migrate`. Browser prompts for auth — username `admin`, password from step 4.

You'll see a status bar. On first visit, `_ddb_internal_kv` and `_db_migrations` are both missing — a **Setup** panel appears. Click **Setup metadata tables** — a confirm dialog shows the DDL. Confirm.

### 7. Create your schema
- The config editor shows your current running config. Since no migrations have been applied yet, the running config and D1 schema are out of sync (D1 is empty).
- Click **Generate preview** — the structured diff shows the initial `users` and `notes` tables to create.
- Click **Apply to D1** — confirm dialog shows all SQL that will run. Confirm.

(Avoid pasting SQL directly into the D1 Console for initial setup. It skips the `_db_migrations` and `_ddb_internal_kv` writes the UI does, which then breaks the admin UI's state detection and future diffs.)

### 8. Iterating on schema
1. Edit the config JSON in the editor — add a field, change a type, add a table.
2. Click **Generate preview**. Review the structured diff and SQL files.
3. Click **Apply to D1** — confirm modal shows exactly what will execute.
4. **Update `config.js` in the Worker editor** to match, Save and Deploy. The D1 schema and `config.js` must stay in sync or runtime queries will break.

### 9. Custom SQL (data migrations, seeds, one-off fixes)
- Give the migration a name (e.g. `fix_null_roles.sql`).
- Type SQL.
- Click **Apply & record** — confirm modal shows the SQL. Destructive SQL (DROP / TRUNCATE / unguarded DELETE) gets a red warning.
- Recorded in `_db_migrations` with the next index, counts toward future diffs.

## Scope & limitations

- **Single admin password** in `worker.js` gates the UI. Fine for a solo dev; not for shared access.
- **Config must stay in sync with D1.** If `config.js` describes a schema that doesn't match D1, queries will fail at runtime. The UI reminds you after every apply.
- **POC-grade.** No multi-env story, no rollback, no automated tests.

## For maintainers (Node required)

- **`teenybase_lib_<ver>.js`** is produced by esbuild from `packages/teenybase/`:

  ```bash
  cd ../teenybase
  npm run build:cf-ui-bundle
  ```

  Writes `../cf-ui-sample/teenybase_lib_<version>.js` (plus the gitignored `.map`). Version comes from `packages/teenybase/package.json`.

  **On a version bump:**
  1. Run `npm run build:cf-ui-bundle` — produces the new versioned file alongside the old one.
  2. Update the import path at the top of `worker.js` to match the new filename.
  3. Delete the old `teenybase_lib_*.js` / `.map` files from `cf-ui-sample/`.

- **`migrate_ui.html.js`** is hand-edited HTML inside a `String.raw\`...\`` template literal. Edit `MIGRATE_UI_HTML` directly — no build step. The template body must not contain unescaped backticks or `${` sequences.
