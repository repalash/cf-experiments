# cf-ui-sample

A teenybase-powered Cloudflare Worker you can deploy **entirely from the Cloudflare dashboard** — no wrangler, no Node, no build step. Download this folder, upload its contents in the dashboard editor, bind a D1 database, done.

You get:
- A working teenybase API with `users` + `notes` tables and JWT auth.
- A password-gated migration admin page at `/_teeny/migrate` that runs the teenybase CLI's core workflow in your browser: diff your config against the running schema, apply migrations to D1, run custom SQL, all tracked in `_db_migrations`.

## 0. Get the folder

Clone the monorepo:

```bash
git clone https://github.com/blitzdotdev/teenybase.git
cd teenybase/packages/cf-ui-sample
```

…or download this folder's files directly from the GitHub web UI (download each file or use the GitHub "Download ZIP" option and extract).

## Files in this folder

| File                           | Upload?   | Role                                                          |
|--------------------------------|-----------|---------------------------------------------------------------|
| `worker.js`                    | yes       | Entry point. Mount routes, write your own handlers here.      |
| `config.js`                    | yes       | Your database settings. Edit freely.                          |
| `migrate-admin.js`             | yes       | `/_teeny/migrate/*` sub-app. Usually no need to open this.    |
| `worker-utils.js`              | yes       | Pure helpers (`q`, `stripManagedFields`, `migrationsEqual`, `createAdminGate`, `buildClearSql`). |
| `migrate_ui.html.js`           | yes       | Migration admin UI (HTML inside an ES module template literal).|
| `teenybase_lib_<ver>.js`       | yes       | Bundled teenybase runtime. Version is in the filename.        |
| `teenybase_lib_<ver>.js.map`   | no        | Sourcemap for debugging. ~2 MB — would exceed free-tier size. |
| `migrations/*.sql`             | optional  | Reference / version control only. The UI applies migrations directly to D1; you don't need to paste these into the D1 Console manually. Delete the folder if you don't want it. |

Before uploading, delete `teenybase_lib_*.js.map` (or hand-pick the files you drag in).

## Step-by-step

### 1. Create the Worker
**Workers & Pages → Create → Create Worker.** Use the **Hello world** template, skip the git repo option, name it, deploy.

### 2. Add the D1 binding
**Settings → Bindings → Add Binding → D1 database.**
- Variable name: **`TEENY_PRIMARY_DB`**
- D1 database: pick an existing one, or type a new name and press Enter to create.

### 3. Edit configuration (mandatory before deploy)

Open the files you downloaded locally and change these values before uploading:

- **`worker.js`** — `MIGRATE_UI_PASSWORD` (top of file). This is the sole gate on `/_teeny/migrate*`, so use something non-guessable. Username is `admin` (or change `MIGRATE_UI_USER` too).
- **`config.js`** — `jwtSecret`: replace the placeholder with a long random string. This signs user JWTs; anyone who knows it can forge tokens.
- **`config.js`** — `appUrl`: set to your worker's URL (e.g. `https://<name>.<subdomain>.workers.dev`).

### 4. Upload the code
From the worker's overview, click **Edit code**.

**Primary path:** drag and drop every file from this folder into the left file panel (skip `teenybase_lib_*.js.map`).

**Fallback if drag-drop fails** (Safari, large batches, etc.):
- Click the `+` next to the file list → "Create new file" → name it exactly (e.g. `config.js`) → paste contents → save.
- Repeat for every file.
- For `migrations/`, first create the folder by typing `migrations/0000_create_table_users.sql` in the filename — the editor creates the folder automatically.

### 5. Deploy
Click **Save and deploy**.

### 6. Verify the API is reachable
Before touching the admin UI, confirm the worker is serving:
- `<worker-url>/api/v1/health` should return `{ok: true}` (or similar).
- `<worker-url>/api/v1/doc/ui` should show the Swagger UI.

If those 404, check that the upload included all files and the deploy succeeded.

### 7. Open the admin UI
Visit `<worker-url>/_teeny/migrate`. Browser prompts for auth — username `admin`, password from step 3.

On first visit the status bar shows `_ddb_internal_kv` and `_db_migrations` as missing; the **Setup** panel appears. Click **Setup metadata tables** → confirm → metadata is created.

### 8. Create your schema
- The editor is pre-filled with your config.
- Click **Generate preview**. The structured diff shows the initial `users` and `notes` tables to create.
- Click **Apply to D1** → confirm → migrations run and are recorded in `_db_migrations`.
- Apply the config back to `config.js` locally OR use the copy-config modal that appears (the UI guides you).

> Don't paste SQL directly into the D1 Console during normal use. That skips `_db_migrations` / `_ddb_internal_kv` tracking and breaks the admin UI's drift detection.

### 9. Iterating on schema
1. Edit the config JSON in the editor — add a field, change a type, add a table.
2. Click **Generate preview**. Review the structured diff and the SQL files.
3. Click **Apply to D1** — confirm modal shows exactly what will execute.
4. Copy the new config from the post-apply modal → paste into `config.js` in the CF editor → **Save and deploy**. D1 and `config.js` must stay in sync.

### 10. Custom SQL (data migrations, seeds, one-off fixes)
- Give the migration a name (e.g. `seed_admin.sql`). Names starting with `NNNN_` (four digits) are reserved for auto-generated migrations and will be rejected.
- Type SQL.
- Click **Apply & record** — confirm modal shows the SQL. Destructive ops (`DROP`, `TRUNCATE`, unguarded `DELETE`) get a red warning.
- Recorded in `_db_migrations` so it counts toward future-state tracking.

Custom SQL requires at least one successful config-diff apply first (so there's a stored `$settings` baseline to pin to).

## Troubleshooting

- **"D1 binding TEENY_PRIMARY_DB is not configured"** — add the binding in step 2 and redeploy.
- **Basic-auth prompt won't accept new password** — browsers cache Basic-auth creds per origin. Close all browser windows for the origin, or use a private/incognito window.
- **Status shows "Config: mismatch" after apply** — you applied via the UI but haven't updated `config.js` yet. Click "Show config to paste into worker.js" in the mismatch panel.
- **Status shows "Config: mismatch" and Sync-from-config.js preview contains DROPs** — `config.js` is *older* than what D1 has. Use "Show config to paste into worker.js" instead; don't apply the DROP preview.
- **500 on `/api/v1/*` but `/_teeny/migrate` works** — `config.js` has a parse error. Fix it in the editor and redeploy. The admin UI stays reachable on purpose so you can recover.
- **`_db_migrations` out of sync with actual D1 schema** — click Clear DB (danger zone) to drop everything, run Setup again, Apply. All data is lost.
- **"Custom names cannot start with a 4-digit prefix"** — rename without the `NNNN_` prefix. Examples: `seed.sql`, `backfill_roles.sql`, `fix_20260420.sql`.

## Scope & limitations

- **Single admin password** in `worker.js` gates the UI. Anyone who has it has full destructive DB access (including Clear DB). Rotate by editing the file and redeploying.
- **Config must stay in sync with D1.** The UI shows a red "Config: mismatch" chip when they drift; resolve via the mismatch panel before continuing.
- **POC-grade.** No multi-env story, no rollback, no automated tests.

## Adding your own routes

**User-facing routes** go in `worker.js` below the admin mount. `c.get('$db')`
gives you the teenybase `$Database` instance; use its `.table(name).select({...})`
/ `.insert({...})` / etc. methods, or hit the auto-mounted REST routes under
`/api/v1/`. The sample `/` handler is a working template.

**New admin endpoints** go in `migrate-admin.js`. Routes register on the sub-app
with relative paths (`app.get('/status', …)`, `app.post('/apply-diff', …)`),
so you don't repeat the `/_teeny/migrate` prefix. The `adminGate` middleware
on the sub-app handles CSRF + D1 binding + Basic auth — no boilerplate
per handler. If the UI needs to call the new endpoint, add a `fetch('./migrate/…')`
in `migrate_ui.html.js` — existing patterns: `refreshStatus` (GET returning JSON),
the `applyDiffBtn` handler (POST with confirm modal).

## Local dev (Node required)

If you want to iterate on the POC locally before deploying to CF, the folder
includes a minimal `package.json` + `wrangler.toml`:

```bash
cd packages/cf-ui-sample
npm install              # pulls wrangler (only)
npm run dev              # → http://localhost:8787, local SQLite-backed D1
# npm run dev:remote     # if you need the real CF edge / real D1
```

The admin UI is at `http://localhost:8787/_teeny/migrate`.
Note: `wrangler dev` spawns from the same `worker.js` the dashboard uploads,
and reads the local SQLite at `.wrangler/state/` — totally isolated from prod.
End users who deploy via the dashboard don't need any of this.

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
