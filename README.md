# cf-ui-sample

A teenybase-powered Cloudflare Worker you can deploy **entirely from the Cloudflare dashboard** — no wrangler, no Node, no build step. Download this folder, upload its contents in the dashboard editor, bind a D1 database, done.

You get:
- A working teenybase API with `users` + `notes` tables and JWT auth.
- A password-gated migration preview page at `/_teeny/migrate` that lets you edit your config, diff against the running one, and download the SQL you need to apply.

## Files in this folder

| File                  | Upload?   | Role                                                          |
|-----------------------|-----------|---------------------------------------------------------------|
| `worker.js`           | yes       | Entry point.                                                  |
| `config.js`           | yes       | Your database settings. Edit freely.                          |
| `teenybase_lib_<ver>.js` | yes    | Bundled teenybase runtime. Filename includes the teenybase version so cache-busting on upgrade is explicit. |
| `migrate_ui.html.js`  | yes       | Migration UI — HTML inside an ES module template literal.     |
| `teenybase_lib_<ver>.js.map` | no | Sourcemap for debugging. 1.9 MB — would exceed free-tier size.|
| `migrations/*.sql`    | optional  | For version control / reference. The worker does not run these; you paste them into the D1 Console yourself. Delete the folder if you don't want it. |

Before uploading, delete `teenybase_lib_*.js.map` from your local copy (or hand-pick the files you drag in).

## Step-by-step

### 1. Create the Worker
- **Workers & Pages → Create → Create Worker.**
- Select the **Hello world** template. Skip the git repo option.
- Give it a name. Click **Deploy**.

### 2. Add the D1 binding
- On the worker's overview page, go to **Bindings → Add Binding**.
- Select **D1 database**. Click **Add Binding**.
- **Variable name:** `TEENY_PRIMARY_DB`
- **D1 Database:** either select an existing D1 database, or type a new name and press Enter to create one.
- Click **Add Binding** — this creates the database (if new) and binds it in one step.

### 3. Upload the code
- On the worker's overview, click **Edit code** — the dashboard opens a multi-file editor.
- In the left-hand file panel, **drag and drop every file from this folder** (skip `teenybase_lib.js.map` — see the table above).
- The `migrations/` folder comes along for reference. Delete it in the editor if you don't want it.

### 4. Set the admin password
At the top of `worker.js` in the editor, change:
```js
const MIGRATE_UI_PASSWORD = 'change-me'
```
to something only you know. This gates the `/_teeny/migrate` page via HTTP Basic auth.

### 5. Deploy
- Click **Save and deploy**.

### 6. Apply the initial schema
- From the worker's overview, open the D1 database you bound → **Console** tab.
- Paste the contents of `migrations/0000_create_table_users.sql` → Execute.
- Paste `migrations/0001_create_table_notes.sql` → Execute.
- In the **Tables** view you should now see `users` and `notes`.

### 7. Use the migration UI
- Visit `<your-worker-url>/_teeny/migrate`. Browser prompts for auth — username `admin`, your password.
- You'll see your current config pre-filled in a textarea.
- Edit the JSON — add a field, change a type, add a table.
- Click **Generate migrations**.
- For each SQL file shown, click **Download** — you'll get files like `0002_alter_table_users.sql`.
- Paste each file's contents into the D1 Console and execute, in order.
- Back in the worker editor, update `config.js` to match the JSON you edited in the textarea. Optionally drop the downloaded `.sql` into the `migrations/` folder for history.
- Save and deploy.

## Scope & limitations

- **Single admin password** in `worker.js`. Fine for a solo dev; not for shared access.
- **Manual migration apply** — the worker does not run SQL against D1. You paste into the D1 Console.
- **Config must stay in sync with D1.** If `config.js` describes a schema that doesn't match D1, queries will fail at runtime.
- **POC-grade.** No multi-env story, no rollback, no automated tests.

## For maintainers (Node required)

- **`teenybase_lib_<ver>.js`** is produced by esbuild from `packages/teenybase/`:

  ```bash
  cd ../teenybase
  npm run build:cf-ui-bundle
  ```

  Writes `../cf-ui-sample/teenybase_lib_<version>.js` (plus the gitignored `.map`) where `<version>` comes from `packages/teenybase/package.json`. Commit the refreshed bundle when teenybase source changes.

  **On a version bump:**
  1. Run `npm run build:cf-ui-bundle` — produces the new versioned file alongside the old one.
  2. Update the import path at the top of `worker.js` to match the new filename.
  3. Delete the old `teenybase_lib_*.js` / `.map` files from `cf-ui-sample/`.

- **`migrate_ui.html.js`** is hand-edited HTML inside a backtick template literal. Edit `MIGRATE_UI_HTML` in that file directly — no build step. Just keep the HTML free of unescaped backticks or `${` interpolation sequences.

To regenerate the initial `migrations/*.sql` after editing `config.js`, use the CLI:

```bash
cd ../teenybase
node bin/teeny.js migrate-diff <empty-prev-config.json> <current-config-as-json> ../cf-ui-sample/migrations
```

(An "empty prev config" is a JSON file with `appUrl`, `jwtSecret`, and `tables: []`.)
