# cf-experiments

Proofs of concept for Cloudflare Workers and teenybase, kept together for context and learning. Each folder was
its own repo; its full history is merged in here, so `git log -- <folder>` shows where it came from.

| Folder | What it tried | What came of it | Original repo |
|---|---|---|---|
| `cf-dynamic-workers-poc/` | teenybase running inside a Cloudflare Dynamic Worker spawned per request with `env.LOADER`, with D1 passed in as an RPC stub and the config, user code, secrets and vars stored in the host's D1 and edited from a browser admin UI (no redeploys) | Worked, including drafts, atomic deploy and `LOADER.get` caching keyed by version. The same shape (dynamic workers spawned through `LOADER`, keyed by bundle hash) became how teenyapp.com runs projects | https://github.com/repalash/cf-dynamic-workers-poc |
| `teenybase-lib-poc-ui/` | A teenybase Worker deployable entirely from the Cloudflare dashboard (no wrangler, Node or build step), using a single bundled `teenybase_lib_<version>.js` and a password-gated migration admin page that diffs the config, applies migrations to D1 and runs SQL in the browser | Worked; it showed the bundled runtime runs as one file with no build step, and is the sister POC to `cf-dynamic-workers-poc`. Includes the last uncommitted edits (an updated bundle and a lockfile), saved as the original repo's branch `wip/snapshot-2026-12-08` | https://github.com/repalash/teenybase-lib-poc-ui |
| `supabase-cf-project-starter/` | A backend starter for a Figma-like project-management app: Supabase tables, functions, triggers and row-level policies in one SQL file, plus a Cloudflare Worker that proxies Supabase and handles user assets and images on R2 | Used as a template (2023 to 2024). `master` is merged into this folder; the original repo's other 9 branches (later product work built on it) are kept here as branches `supabase-cf-project-starter/<name>` | https://github.com/repalash/supabase-cf-project-starter |
