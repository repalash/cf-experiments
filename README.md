# cf-experiments

Proofs of concept for Cloudflare Workers and teenybase.

| Folder | What it tries | Result |
|---|---|---|
| `cf-dynamic-workers-poc/` | teenybase running inside a Cloudflare Dynamic Worker spawned per request with `env.LOADER`, with D1 passed in as an RPC stub, and the config, user code, secrets and vars stored in the host's D1 and edited from a browser admin UI (no redeploys) | Works, including drafts, atomic deploys and `LOADER.get` caching keyed by version. The same shape (dynamic Workers spawned through `LOADER`, keyed by bundle hash) is how [teenyapp.com](https://teenyapp.com) runs projects |
| `teenybase-lib-poc-ui/` | A teenybase Worker deployable entirely from the Cloudflare dashboard (no wrangler, Node or build step), using a single bundled `teenybase_lib_<version>.js` and a password-gated migration page that diffs the config, applies migrations to D1 and runs SQL in the browser | Works: the bundled runtime runs as one file with no build step |
| `supabase-cf-project-starter/` | A backend starter for a Figma-like project-management app: Supabase tables, functions, triggers and row-level policies in one SQL file, plus a Cloudflare Worker that proxies Supabase and handles user assets and images on R2 | Used as a template for small apps |

Built on [teenybase](https://github.com/teenybase/teenybase) where noted.
