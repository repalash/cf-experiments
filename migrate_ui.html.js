// Renders the admin UI HTML page. `data` is the bootstrap JSON the client picks
// up from `window.CONFIG_DATA` — contains the applied + imported configs and
// teenybase table names. Sanitized before interpolation so a user-config string
// can't break out of the inline `<script>` tag:
//   * `<` → \u003c prevents `</script>` closure.
//   * U+2028 / U+2029 → escaped — valid JSON, but JS treats them as line terminators
//     inside string literals (would break the inline script parse).
// String.raw preserves backslash escapes (e.g. `\n` in the HTML's embedded JS stays
// as 2 chars, not a newline). Template body must not contain unescaped backticks
// or `${` sequences — every interpolation site must be intentional.
export function renderMigrateUI(data) {
  const injected = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  return String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Teenybase — Migration Admin</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap">
<style>
  /* ---- Reset (minimal, modern) ---- */
  *, *::before, *::after { box-sizing: border-box; }
  * { margin: 0; }
  html { -moz-tab-size: 2; tab-size: 2; }
  html, body { height: 100%; }
  body { line-height: 1.5; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
  img, svg { display: block; }
  input, button, textarea, select { font: inherit; color: inherit; }
  button { background: none; border: 0; cursor: pointer; padding: 0; }
  a { color: inherit; text-decoration: none; }

  /* ---- Design tokens ---- */
  :root {
    --bg:        #0c0d11;
    --bg-1:     #14161b;
    --bg-2:     #0a0b0e;
    --bg-hover: #1a1d24;
    --border:    #22252c;
    --border-strong: #2e323b;
    --text:      #e5e7eb;
    --text-2:    #c3c7d0;
    --text-3:    #8b8f99;
    --text-4:    #60646d;
    --accent:    #ff8a3d;              /* warm terminal amber */
    --accent-ink:#1a0f06;
    --link:      #82c8ff;
    --ok:        #7ee787;
    --ok-bg:     rgba(126,231,135,0.08);
    --ok-border: rgba(126,231,135,0.28);
    --warn:      #f3d98b;
    --warn-bg:   rgba(243,217,139,0.08);
    --warn-border: rgba(243,217,139,0.28);
    --err:       #ffa9a0;
    --err-bg:    rgba(255,169,160,0.08);
    --err-border:rgba(255,169,160,0.28);
    --danger:    #d9574f;

    --r-xs: 4px; --r-sm: 6px; --r-md: 8px; --r-lg: 12px;
    --s-1: 4px;  --s-2: 8px;  --s-3: 12px; --s-4: 16px; --s-5: 20px; --s-6: 24px; --s-8: 32px;

    --font-sans: 'IBM Plex Sans', ui-sans-serif, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif;
    --font-mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;

    --fs-xs: 13px; --fs-sm: 14px; --fs-md: 15px; --fs-lg: 17px; --fs-xl: 19px;
  }

  /* ---- Base ---- */
  body { font-family: var(--font-sans); font-size: var(--fs-md); background: var(--bg); color: var(--text); font-feature-settings: "ss01", "cv11"; }
  code, pre { font-family: var(--font-mono); }
  ::selection { background: rgba(255,138,61,0.25); }

  /* ---- Layout ---- */
  header.site {
    padding: var(--s-4) var(--s-5);
    background: linear-gradient(180deg, var(--bg-1), var(--bg));
    border-bottom: 1px solid var(--border);
    display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-5);
  }
  header.site h1 {
    font-weight: 600; font-size: var(--fs-lg);
    letter-spacing: -0.015em;
    color: var(--text);
  }
  header.site h1 .dot { color: var(--accent); margin-right: 2px; }
  header.site .sub { color: var(--text-3); font-size: var(--fs-sm); }
  main { max-width: 1120px; margin: 0 auto; padding: var(--s-5); display: flex; flex-direction: column; gap: var(--s-4); }

  /* ---- Panels ---- */
  .panel {
    background: var(--bg-1);
    border: 1px solid var(--border);
    border-radius: var(--r-md);
    padding: var(--s-4) var(--s-5);
    display: flex; flex-direction: column; gap: var(--s-3);
  }
  .panel h2 {
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--text-3);
    text-transform: uppercase;
    letter-spacing: 0.12em;
  }
  .panel .hint { color: var(--text-3); font-size: var(--fs-sm); max-width: 72ch; }
  #dangerPanel h2 { color: var(--danger); }
  #syncPanel h2 { color: var(--warn); }

  /* ---- Form controls ---- */
  label { display: block; font-size: var(--fs-sm); color: var(--text-3); }
  .editor {
    width: 100%; min-height: 360px;
    border: 1px solid var(--border);
    border-radius: var(--r-sm);
    font-size: var(--fs-xs); line-height: 1.55;
  }
  .editor.small { min-height: 200px; }
  input[type=number], input[type=text] {
    background: var(--bg-2); color: var(--text-2);
    border: 1px solid var(--border);
    border-radius: var(--r-sm);
    padding: 6px 10px;
    font-size: var(--fs-sm);
    transition: border-color 120ms ease;
  }
  input[type=number] { width: 88px; }
  /* Migration-name input holds a filename — mono reinforces that. */
  input[type=text]   { min-width: 260px; font-family: var(--font-mono); font-size: var(--fs-xs); }
  input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 2px rgba(255,138,61,0.15); }
  /* Read-only prefix adornment next to the filename input. The prefix + input live in a
     gap:0 wrapper so the two visually fuse into one control; parent .actions/.group use
     flex gap for other children. */
  .name-group { display: inline-flex; align-items: stretch; gap: 0; }
  .name-prefix {
    font-family: var(--font-mono); font-size: var(--fs-xs);
    padding: 6px 10px;
    background: var(--bg-hover); color: var(--text-3);
    border: 1px solid var(--border); border-right: 0;
    border-radius: var(--r-sm) 0 0 var(--r-sm);
    display: inline-flex; align-items: center;
  }
  .name-group > input[type=text] { border-top-left-radius: 0; border-bottom-left-radius: 0; min-width: 200px; }

  /* ---- Buttons ---- */
  .actions { display: flex; gap: var(--s-2); align-items: center; flex-wrap: wrap; }
  .actions .group { display: flex; gap: var(--s-2); align-items: center; color: var(--text-3); font-size: var(--fs-sm); }

  button {
    background: var(--accent); color: var(--accent-ink);
    padding: 8px 14px; border-radius: var(--r-sm);
    font-weight: 500; letter-spacing: 0.01em;
    transition: transform 80ms ease, background 120ms ease, box-shadow 120ms ease;
  }
  button:hover { background: #ffa160; }
  button:active { transform: translateY(1px); }
  button:focus-visible { outline: none; box-shadow: 0 0 0 2px rgba(255,138,61,0.35); }
  button:disabled { background: var(--bg-hover); cursor: not-allowed; color: var(--text-4); transform: none; }
  button.ghost {
    background: transparent; color: var(--text-2);
    border: 1px solid var(--border-strong);
  }
  button.ghost:hover { background: var(--bg-hover); color: var(--text); border-color: var(--border-strong); }
  button.danger { background: var(--danger); color: #fff; }
  button.danger:hover { background: #e96a62; }

  .status-msg { color: var(--text-3); font-size: var(--fs-sm); }

  /* ---- Banners (warn/err/ok) — parent panels use flex-gap, so banners carry no margin ---- */
  .warn, .err, .ok {
    padding: 10px 12px;
    border-radius: var(--r-sm);
    font-size: var(--fs-sm);
    border: 1px solid transparent;
  }
  .warn { background: var(--warn-bg); border-color: var(--warn-border); color: var(--warn); }
  .err  { background: var(--err-bg);  border-color: var(--err-border);  color: var(--err); white-space: pre-wrap; }
  .ok   { background: var(--ok-bg);   border-color: var(--ok-border);   color: var(--ok); }

  #diffOutput { display: flex; flex-direction: column; gap: var(--s-3); }
  #diffOutput:empty { display: none; }

  /* ---- Diff items ---- */
  /* Structured diff list — tighter than body prose so table/field entries read as a dense catalog. */
  .diff-item { padding: 3px 0; font-size: var(--fs-sm); line-height: 1.35; }
  .diff-add  { color: var(--ok); }
  .diff-drop { color: var(--err); }
  .diff-mod  { color: var(--warn); }
  .diff-sub  { padding-left: var(--s-6); color: var(--text-3); font-size: var(--fs-xs); line-height: 1.35; }

  /* ---- Disclosure <details> ---- */
  details {
    border: 1px solid var(--border);
    border-radius: var(--r-sm);
    background: var(--bg-2);
  }
  details + details { margin-top: var(--s-1); }
  details summary {
    list-style: none;
    padding: 10px 12px;
    cursor: pointer;
    display: flex; align-items: center; gap: var(--s-3);
    font-size: var(--fs-sm);
    color: var(--text-2); user-select: none;
  }
  details summary .name { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--text); }
  details summary::-webkit-details-marker { display: none; }
  details summary .caret { display: inline-block; transition: transform 120ms ease; color: var(--text-4); }
  details[open] summary .caret { transform: rotate(90deg); }
  details summary .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  details summary .icon-btns { display: flex; gap: var(--s-1); }
  .icon-btn {
    width: 30px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
    background: transparent; border: 1px solid var(--border-strong); border-radius: var(--r-xs);
    color: var(--text-3); font-size: var(--fs-md);
    transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
  }
  .icon-btn:hover { background: var(--bg-hover); color: var(--text); }
  .icon-btn.copied { color: var(--ok); border-color: var(--ok-border); }
  details pre {
    margin: 0;
    padding: 12px 14px;
    background: var(--bg-2);
    color: var(--text-2);
    font-size: var(--fs-xs);
    line-height: 1.55;
    overflow-x: auto;
    border-top: 1px solid var(--border);
  }

  /* ---- Status chips ---- */
  .status-row { display: flex; gap: var(--s-2); flex-wrap: wrap; align-items: center; }
  .status-row .item {
    display: inline-flex; align-items: center;
    font-size: var(--fs-sm);
    font-weight: 500;
    line-height: 1;
    padding: 7px 12px;
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    background: var(--bg-2);
    color: var(--text-3);
  }
  .status-row .item.ok  { color: var(--ok);  border-color: var(--ok-border); background: var(--ok-bg); }
  .status-row .item.bad { color: var(--err); border-color: var(--err-border); background: var(--err-bg); }

  /* ---- Routes ---- */
  .routes { display: flex; flex-direction: column; gap: var(--s-1); font-size: var(--fs-sm); }
  .routes .route { display: flex; gap: var(--s-3); align-items: baseline; }
  .routes .label { color: var(--text-4); min-width: 72px; font-weight: 600; text-transform: uppercase; font-size: var(--fs-xs); letter-spacing: 0.06em; }
  .routes a { color: var(--link); font-family: var(--font-mono); font-size: var(--fs-xs); border-bottom: 1px dashed transparent; transition: border-color 120ms ease; }
  .routes a:hover { border-bottom-color: var(--link); }
  .routes .tmpl { color: var(--text-3); font-family: var(--font-mono); font-size: var(--fs-xs); overflow-wrap: anywhere; }

  /* ---- Modal ---- */
  .modal-backdrop {
    position: fixed; inset: 0; z-index: 1000;
    display: none; align-items: center; justify-content: center; padding: var(--s-5);
    background: rgba(6,7,10,0.72);
    backdrop-filter: blur(6px);
  }
  .modal-backdrop.open { display: flex; }
  .modal {
    background: var(--bg-1);
    border: 1px solid var(--border-strong);
    border-radius: var(--r-md);
    width: 100%; max-width: 940px; max-height: 82vh;
    display: flex; flex-direction: column;
    box-shadow: 0 24px 64px -12px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,138,61,0.06);
  }
  .modal > header {
    padding: var(--s-4) var(--s-5);
    border-bottom: 1px solid var(--border);
    background: transparent;
  }
  .modal > header h2 {
    margin: 0;
    font-size: var(--fs-md); font-weight: 600;
    letter-spacing: -0.005em;
    color: var(--text);
  }
  .modal .body { padding: var(--s-4) var(--s-5); overflow: auto; flex: 1; display: flex; flex-direction: column; gap: var(--s-3); }
  .modal > footer { padding: var(--s-4) var(--s-5); border-top: 1px solid var(--border); display: flex; gap: var(--s-2); justify-content: flex-end; }
  .modal pre {
    background: var(--bg-2); border: 1px solid var(--border); border-radius: var(--r-sm);
    padding: 12px 14px; color: var(--text-2);
    font-family: var(--font-mono); font-size: var(--fs-xs); line-height: 1.55;
    overflow: auto;
  }
  .modal .destructive {
    background: var(--err-bg); border: 1px solid var(--err-border); color: var(--err);
    padding: 10px 12px; border-radius: var(--r-sm); font-size: var(--fs-sm);
  }

  /* ---- Ace overrides so it blends with the palette ---- */
  .editor, .ace_editor {
    border-radius: var(--r-sm);
    font-family: var(--font-mono) !important;
  }
  .ace_editor .ace_gutter { background: var(--bg-2) !important; }

  .hidden { display: none !important; }
</style>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/css/ace.min.css">
<script src="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/src-min-noconflict/ace.js"></script>
<script src="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/src-min-noconflict/mode-json.js"></script>
<script src="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/src-min-noconflict/mode-sql.js"></script>
<script src="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/src-min-noconflict/theme-tomorrow_night.js"></script>
</head>
<body>
<header class="site">
  <h1><span class="dot">▸</span>teenybase <span style="color:var(--text-3);font-weight:400"> / migration admin</span></h1>
  <span class="sub">a browser CLI for teenybase migrations</span>
</header>
<main>

  <!-- Status + routes -->
  <div class="panel" id="statusPanel">
    <h2>Status</h2>
    <div class="status-row">
      <span class="item" id="stKv">KV table: …</span>
      <span class="item" id="stMig">Migrations table: …</span>
      <span class="item" id="stCount">Applied: …</span>
      <span class="item" id="stVersion">Version: …</span>
    </div>
    <div class="routes">
      <div class="route"><span class="label">CRUD:</span><span class="tmpl">/api/v1/table/{table}/[select | list | view/:id | insert | update | edit/:id | delete]</span></div>
      <div class="route"><span class="label">Auth:</span><span class="tmpl">/api/v1/table/{table}/auth/[sign-up | login-password | refresh-token | ...]</span></div>
      <div class="route"><span class="label">Health:</span><a href="/api/v1/health" target="_blank" rel="noopener">/api/v1/health</a></div>
      <div class="route"><span class="label">Swagger:</span><a href="/api/v1/doc/ui" target="_blank" rel="noopener">/api/v1/doc/ui</a></div>
      <div class="route"><span class="label">Admin:</span><a href="/api/v1/pocket/" target="_blank" rel="noopener">/api/v1/pocket/</a></div>
    </div>
    <div id="statusNote"></div>
  </div>

  <!-- Setup -->
  <div class="panel hidden" id="setupPanel">
    <h2>Setup</h2>
    <p class="hint">Metadata tables are missing. Click Setup to create them. Idempotent — safe to re-run.</p>
    <div class="actions">
      <button id="setupBtn">Setup metadata tables</button>
    </div>
  </div>

  <!-- No config applied yet (post-setup, pre-first-apply) -->
  <div class="panel hidden" id="notAppliedPanel">
    <h2>No config applied yet</h2>
    <p class="hint">Metadata tables are ready but <code>$settings</code> hasn't been written. Edit the config below if needed, click <strong>Generate preview</strong> to see the migrations, then <strong>Apply to D1</strong> to run them.</p>
  </div>

  <!-- Config drift -->
  <div class="panel hidden" id="syncPanel">
    <h2>Config mismatch</h2>
    <p class="hint">Pick the button that matches what you just did:</p>
    <ul class="hint" style="margin:0;padding-left:20px;line-height:1.6">
      <li><strong>Show config to paste</strong> — you applied via UI and config.js needs to catch up. Copies the applied config to your clipboard.</li>
      <li><strong>Sync from config.js</strong> — config.js has new changes not yet applied. Loads config.js into the editor, shows the diff, you Apply.</li>
      <li><strong>Mark config.js as applied</strong> — D1 already matches config.js (you ran mixed SQL manually, restored a backup, etc). Advances <code>$settings</code> without running any SQL.</li>
    </ul>
    <div class="actions">
      <button id="showAppliedBtn" class="ghost">Show config to paste into worker.js</button>
      <button id="syncBtn" class="ghost">Sync from config.js (load &amp; preview)</button>
      <button id="markAppliedBtn" class="ghost">Mark config.js as applied</button>
    </div>
  </div>

  <!-- Schema migrations (config-driven) -->
  <div class="panel" id="diffPanel">
    <h2>Schema migrations</h2>
    <p class="hint">Edit the config. Click Generate preview to see the auto-generated migrations, review, then Apply.</p>
    <label>Running config (edit in place to become the "next" config)</label>
    <div id="configEditor" class="editor"></div>
    <div class="actions">
      <button id="generateBtn">Generate preview</button>
      <button id="resetBtn" class="ghost">Reset</button>
      <span class="status-msg" id="diffStatus"></span>
    </div>
    <div id="diffOutput"></div>
  </div>

  <!-- Custom SQL -->
  <div class="panel" id="customPanel">
    <h2>Data-only SQL migration</h2>
    <p class="hint">For seeds, backfills, one-off fixes. Schema changes (tables, indexes, triggers) belong in <strong>Schema migrations</strong> above.</p>
    <div class="actions">
      <span class="group">
        <label for="customName" style="margin:0">Name</label>
        <span class="name-group">
          <span class="name-prefix" id="customNamePrefix">00000_</span>
          <input type="text" id="customName" placeholder="backfill_roles.sql">
        </span>
      </span>
    </div>
    <label>SQL</label>
    <div id="sqlEditor" class="editor small"></div>
    <div class="actions">
      <button id="customApplyBtn">Apply &amp; record</button>
      <span class="status-msg" id="customStatus"></span>
    </div>
  </div>

  <!-- Migration history -->
  <div class="panel" id="historyPanel">
    <h2>Migration history</h2>
    <p class="hint">All migrations recorded in <code>_db_migrations</code>, in order applied.</p>
    <div class="actions">
      <button id="historyBtn" class="ghost">Load</button>
      <span class="status-msg" id="historyStatus"></span>
    </div>
    <div id="historyOutput"></div>
  </div>

  <!-- Danger zone -->
  <div class="panel" id="dangerPanel">
    <h2>Danger zone</h2>
    <p class="hint">Drop every user table in D1, leaving a blank database. Use this to re-run the whole setup flow from scratch.</p>
    <div class="actions">
      <button id="clearBtn" class="danger">Clear DB</button>
      <span class="status-msg" id="clearStatus"></span>
    </div>
  </div>

</main>

<!-- Confirm modal -->
<div class="modal-backdrop" id="modal">
  <div class="modal">
    <header><h2 id="modalTitle">Confirm</h2></header>
    <div class="body" id="modalBody"></div>
    <footer>
      <button class="ghost" id="modalCancel">Cancel</button>
      <button id="modalConfirm">Confirm &amp; execute</button>
    </footer>
  </div>
</div>

<script>
  const CONFIG_DATA = ${injected};
  // Editor pre-fill: applied state (what D1 actually has) if present, else imported.
  const PREV_CONFIG = CONFIG_DATA.applied ?? CONFIG_DATA.imported;
  const IMPORTED_CONFIG = CONFIG_DATA.imported;
  const KV_TABLE = CONFIG_DATA.tables.kv;
  const MIGRATIONS_TABLE = CONFIG_DATA.tables.migrations;

  const $ = (id) => document.getElementById(id);
  const diffOutput = $('diffOutput');
  const diffStatus = $('diffStatus');
  const customStatus = $('customStatus');
  // Next NNNNN_ prefix for the next user migration, refreshed from /status. Server
  // validates on apply; stale values produce 409 DRIFT.
  let nextIndex = 10000;
  const padIdx = (n) => String(n).padStart(5, '0');

  const pretty = (obj) => JSON.stringify(obj, null, 2);
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  // Per-line heuristics so multiline SQL can't mask keywords.
  const matchesAny = (sql, re) => String(sql).split(/\r?\n/).some(line => re.test(line));
  const looksDestructive = (sql) => matchesAny(sql, /(^|\W)(DROP\s+(TABLE|COLUMN|INDEX|VIEW|TRIGGER)|ALTER\s+TABLE\s+\w+\s+DROP|TRUNCATE|DELETE\s+FROM)/i);
  const looksSchematic = (sql) => matchesAny(sql, /(^|\W)(CREATE\s+(TABLE|INDEX|TRIGGER|VIEW|VIRTUAL\s+TABLE)|ALTER\s+TABLE|DROP\s+(TABLE|INDEX|TRIGGER|VIEW)|RENAME\s+(TO|COLUMN)|VACUUM)/i);
  const isEmptyOrCommentsOnly = (sql) =>
    String(sql).split(/\r?\n/).every(l => { const t = l.trim(); return !t || t.startsWith('--'); });
  // <details> block shared by every migration preview (setup, auto-apply, edited-apply review, custom SQL confirm).
  const sqlBlock = (name, sql) =>
    '<details open><summary>' + esc(name) + '</summary><pre>' + esc(sql) + '</pre></details>';
  const sqlBlocksFrom = (entries) => entries.map(m => sqlBlock(m.name, m.sql)).join('');

  const ICON_COPY = '&#x1F4CB;';
  const ICON_DOWNLOAD = '&#x2B07;';
  const ICON_CARET = '&#x25B6;';
  const ICON_OK = '&#x2714;';

  const configEditor = ace.edit('configEditor', { mode: 'ace/mode/json', theme: 'ace/theme/tomorrow_night', fontSize: 12, showPrintMargin: false, tabSize: 2, useSoftTabs: true, wrap: false });
  const sqlEditor = ace.edit('sqlEditor', { mode: 'ace/mode/sql', theme: 'ace/theme/tomorrow_night', fontSize: 12, showPrintMargin: false, tabSize: 2, useSoftTabs: true, wrap: true });
  sqlEditor.setValue('-- Custom SQL. Example:\n-- UPDATE users SET role = \'user\' WHERE role IS NULL;\n', -1);
  configEditor.setValue(pretty(PREV_CONFIG), -1);
  $('resetBtn').addEventListener('click', () => configEditor.setValue(pretty(PREV_CONFIG), -1));

  $('syncBtn').addEventListener('click', async () => {
    configEditor.setValue(pretty(IMPORTED_CONFIG), -1);
    await runGenerate();
    diffOutput.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Open the "copy config to paste into worker.js" modal.
  // Fetches fresh from /status so it's always authoritative (post-apply state).
  async function openPasteConfigModal(intro) {
    let cfg;
    try {
      const res = await fetch('./migrate/status', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.applied) {
        alert('Nothing applied yet — no config to copy.');
        return;
      }
      cfg = data.applied;
    } catch (e) {
      alert('Failed to fetch applied config: ' + e.message);
      return;
    }
    const json = JSON.stringify(cfg, null, 2);
    const body =
      (intro ? '<p class="hint">' + intro + '</p>' : '') +
      '<p class="hint">Copy the JSON below and replace the <code>config</code> object in your worker\'s <code>config.js</code> (JSON is valid JS — drop it in as an object literal). Then Save and Deploy the worker.</p>' +
      '<pre id="pasteConfigPre">' + esc(json) + '</pre>';
    showCopyModal({ title: 'Paste this into your worker.js config.js', bodyHtml: body, copyText: json });
  }

  $('showAppliedBtn').addEventListener('click', () => openPasteConfigModal());

  $('markAppliedBtn').addEventListener('click', async () => {
    // Fetch a fresh $settings_version right before submitting. The server's apply CAS
    // rejects our batch if another apply advances the counter between this read and
    // the transaction.
    let baselineVersion = undefined;
    try {
      const r = await fetch('./migrate/status', { credentials: 'same-origin' });
      if (r.ok) baselineVersion = (await r.json()).version ?? null;
    } catch {}
    if (baselineVersion === undefined) {
      alert('Could not read current $settings_version — aborting so we don\'t submit without CAS protection. Refresh and try again.');
      return;
    }

    showModal({
      title: 'Mark config.js as applied',
      bodyHtml:
        '<div class="warn">No SQL will run. This only advances <code>$settings</code> to match your worker\'s <code>config.js</code>. Use when D1 is already at this state.</div>' +
        '<p class="hint">Common cases:</p>' +
        '<ul class="hint" style="padding-left:20px;line-height:1.6">' +
          '<li>You ran mixed schema + data SQL via Custom SQL / D1 Console.</li>' +
          '<li>You restored D1 from a backup.</li>' +
          '<li>You migrated from a teenybase-CLI-managed deployment.</li>' +
        '</ul>' +
        '<p class="hint">Applied config (what <code>$settings</code> will be set to):</p>' +
        '<pre>' + esc(pretty(IMPORTED_CONFIG)) + '</pre>',
      destructive: false,
      onConfirm: async () => {
        try {
          const res = await fetch('./migrate/apply', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              config: IMPORTED_CONFIG,
              markAsApplied: true,
              baselineVersion,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            alert((data.code === 'DRIFT' ? data.error : 'Failed: ' + (data.error || 'HTTP ' + res.status)));
            return;
          }
          await refreshStatus();
          $('statusNote').innerHTML = '<div class="ok">Marked as applied. <code>$settings</code> advanced to match <code>config.js</code>.</div>';
          // Content already matched, but the version stamp did advance — bundle needs
          // the new number or the worker will warn about version mismatch.
          if (typeof data.version === 'number' && data.version !== baselineVersion) {
            await openPasteConfigModal('Version advanced to ' + data.version + '. Paste the JSON below into <code>config.js</code> and redeploy so the bundled <code>settings.version</code> matches D1.');
          }
        } catch (e) {
          alert('Failed: ' + e.message);
        }
      },
    });
  });

  // ---------- Migration history ----------
  $('historyBtn').addEventListener('click', async () => {
    const btn = $('historyBtn');
    btn.disabled = true;
    $('historyStatus').textContent = 'Loading…';
    try {
      const res = await fetch('./migrate/history', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      const migrations = data.migrations || [];
      $('historyStatus').textContent = migrations.length
        ? migrations.length + ' migration' + (migrations.length === 1 ? '' : 's')
        : 'No applied migrations.';
      if (!migrations.length) {
        $('historyOutput').innerHTML = '';
      } else {
        $('historyOutput').innerHTML = migrations.map(m =>
          '<details>' +
            '<summary>' +
              '<span class="caret">' + ICON_CARET + '</span>' +
              '<span class="name">' + esc(m.name) + '</span>' +
              '<span class="icon-btns">' +
                '<button class="icon-btn" title="Copy SQL" onclick="event.stopPropagation(); event.preventDefault(); copySql(this)">' + ICON_COPY + '</button>' +
                '<button class="icon-btn" title="Download .sql" onclick="event.stopPropagation(); event.preventDefault(); downloadSql(this, &quot;' + esc(m.name) + '&quot;)">' + ICON_DOWNLOAD + '</button>' +
              '</span>' +
            '</summary>' +
            '<pre>' + esc(m.sql) + '</pre>' +
          '</details>'
        ).join('');
      }
      btn.textContent = 'Refresh';
    } catch (e) {
      $('historyStatus').textContent = '';
      alert('History load failed: ' + e.message);
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Clear DB ----------
  $('clearBtn').addEventListener('click', async () => {
    $('clearStatus').textContent = 'Loading…';
    let preview;
    try {
      const res = await fetch('./migrate/clear-preview', { credentials: 'same-origin' });
      preview = await res.json();
      if (!res.ok) throw new Error(preview.error || 'HTTP ' + res.status);
    } catch (e) {
      $('clearStatus').textContent = '';
      alert('Failed to load preview: ' + e.message); return;
    }
    $('clearStatus').textContent = '';
    const count = preview.names.length;
    const skipped = preview.skipped || [];
    const skippedBlock = skipped.length
      ? '<p class="hint">Protected tables that will <strong>not</strong> be dropped (D1 internals / unknown <code>_</code>-prefixed):</p><pre>' + esc(skipped.join('\n')) + '</pre>'
      : '';
    showModal({
      title: count ? ('Drop ' + count + ' table' + (count === 1 ? '' : 's')) : 'Clear DB',
      bodyHtml:
        '<div class="destructive">⚠ Every user table will be dropped. All data is permanently lost. SQLite system tables (<code>sqlite_*</code>) and D1 internals (other <code>_</code>-prefixed tables that aren\'t teenybase\'s) are untouched.</div>' +
        (count
          ? '<p class="hint">These tables will be dropped:</p><pre>' + esc(preview.names.join('\n')) + '</pre>' +
            skippedBlock +
            '<p class="hint">The following SQL will run:</p><pre>' + esc(preview.sql) + '</pre>'
          : '<p class="hint">No user tables in the DB. Nothing to drop.</p>' + skippedBlock),
      destructive: count > 0,
      onConfirm: async () => {
        $('clearStatus').textContent = 'Clearing…';
        try {
          const res = await fetch('./migrate/clear', { method: 'POST', credentials: 'same-origin' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          $('clearStatus').textContent = 'Dropped ' + (data.dropped ?? 0) + ' table(s). Run Setup above to reinitialize.';
          await refreshStatus();
          // Setup panel just became visible — pull the user's eye there.
          $('setupPanel').scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {
          $('clearStatus').textContent = '';
          alert('Clear failed: ' + e.message);
        }
      },
    });
  });

  // ---------- Modal ----------
  // One shared modal element; the "action" function decides whether to close.
  let pendingAction = null;
  function closeModal() { $('modal').classList.remove('open'); pendingAction = null; }
  $('modalCancel').addEventListener('click', closeModal);
  $('modalConfirm').addEventListener('click', async () => {
    const fn = pendingAction; if (fn) await fn();
  });

  // Confirm-style modal: destructive/apply flows. Confirm closes the modal + runs onConfirm.
  function showModal({ title, bodyHtml, destructive, onConfirm }) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = bodyHtml;
    const confirmBtn = $('modalConfirm');
    const cancelBtn = $('modalCancel');
    confirmBtn.classList.toggle('danger', !!destructive);
    confirmBtn.textContent = destructive ? 'Confirm & execute (destructive)' : 'Confirm & execute';
    cancelBtn.textContent = 'Cancel';
    pendingAction = async () => {
      closeModal();
      if (onConfirm) await onConfirm();
    };
    $('modal').classList.add('open');
  }

  // Copy-style modal: JSON preview with a copy button. Copy doesn't close —
  // user can keep the modal open to re-copy, close via Cancel when done.
  function showCopyModal({ title, bodyHtml, copyText }) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = bodyHtml;
    const confirmBtn = $('modalConfirm');
    const cancelBtn = $('modalCancel');
    confirmBtn.classList.remove('danger');
    confirmBtn.textContent = 'Copy to clipboard';
    cancelBtn.textContent = 'Close';
    pendingAction = async () => {
      try {
        await navigator.clipboard.writeText(copyText);
        const original = confirmBtn.textContent;
        confirmBtn.textContent = 'Copied ✓';
        setTimeout(() => { if (confirmBtn.textContent === 'Copied ✓') confirmBtn.textContent = original; }, 1500);
      } catch {
        alert('Clipboard failed; select the text and copy manually.');
      }
    };
    $('modal').classList.add('open');
  }

  // ---------- Status ----------
  async function refreshStatus() {
    const setItem = (id, ok, text) => { const el = $(id); el.textContent = text; el.classList.remove('ok','bad'); el.classList.add(ok ? 'ok' : 'bad'); };
    try {
      const res = await fetch('./migrate/status', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const s = await res.json();

      setItem('stKv', s.setup.kv, 'Internal KV: ' + (s.setup.kv ? 'Ready' : 'Missing'));
      setItem('stMig', s.setup.migrations, 'Migrations log: ' + (s.setup.migrations ? 'Ready' : 'Missing'));

      $('stCount').textContent = 'Applied migrations: ' + s.appliedCount;
      $('stCount').classList.remove('bad');
      // Settings version from $settings_version KV row. Shows "—" when uninitialised (fresh DB).
      $('stVersion').textContent = 'Settings version: ' + (s.version == null ? '—' : s.version);
      $('stVersion').classList.remove('bad');

      nextIndex = Number.isFinite(s.nextIndex) ? s.nextIndex : 10000;
      // Keep the visible adornment in both name inputs in sync with the server's next slot.
      const prefixEl = $('customNamePrefix'); if (prefixEl) prefixEl.textContent = padIdx(nextIndex) + '_';
      const diffPrefixEl = $('diffCustomNamePrefix'); if (diffPrefixEl) diffPrefixEl.textContent = padIdx(nextIndex) + '_';

      // Panel-toggle state machine — exactly one of {setup, not-applied, mismatch} is
      // visible at a time. The panel itself is the "what to do next" signal; chips are
      // pure informational readouts (no red-for-the-sake-of-red).
      const needsSetup = !s.setup.kv || !s.setup.migrations;
      $('statusNote').innerHTML = '';
      $('setupPanel').classList.toggle('hidden', !needsSetup);
      $('notAppliedPanel').classList.toggle('hidden', needsSetup || s.configSync !== 'not-applied');
      $('syncPanel').classList.toggle('hidden', needsSetup || s.configSync !== 'out-of-sync');

      // Generate / apply are meaningless without the metadata tables.
      $('generateBtn').disabled = needsSetup;
      $('customApplyBtn').disabled = needsSetup;
      $('syncBtn').disabled = needsSetup;
      $('showAppliedBtn').disabled = needsSetup;
      $('markAppliedBtn').disabled = needsSetup;
      $('historyBtn').disabled = needsSetup;
      $('diffStatus').textContent = needsSetup ? 'Generate / Apply disabled until setup is complete.' : '';
    } catch (e) {
      $('statusNote').innerHTML = '<div class="err">Status fetch failed: ' + esc(e.message) + '</div>';
    }
  }

  // ---------- Setup ----------
  // Setup runs: (a) bootstrap CREATE _db_migrations (un-logged — can't record the log's
  // own creation), and (b) the infra migration entries listed below (logged rows in
  // _db_migrations). The preview endpoint returns exactly the entries that will be
  // recorded — same shape as the apply confirm modal so the user sees file-level detail.
  $('setupBtn').addEventListener('click', async () => {
    let entries;
    try {
      const res = await fetch('./migrate/setup-preview', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      entries = data.entries || [];
    } catch (e) {
      alert('Setup preview failed: ' + e.message);
      return;
    }
    const sqlBlocks = entries.length
      ? sqlBlocksFrom(entries)
      : '<p class="hint">No infra migrations to record — metadata tables already in place.</p>';
    showModal({
      title: 'Set up teenybase metadata tables',
      bodyHtml:
        '<p class="hint">The <code>' + esc(MIGRATIONS_TABLE) + '</code> table will be bootstrapped un-logged (can\'t record its own creation). The following infra migrations will then be recorded in it and executed. Idempotent — safe to re-run.</p>' +
        sqlBlocks,
      destructive: false,
      onConfirm: async () => {
        try {
          const res = await fetch('./migrate/setup', { method: 'POST', credentials: 'same-origin' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          await refreshStatus();
          alert('Setup complete.');
        } catch (e) {
          alert('Setup failed: ' + e.message);
        }
      },
    });
  });

  // ---------- Diff generate ----------
  let lastDiffPayload = null;

  // Extracted so callers (syncBtn) can await the full cycle — generateBtn's click handler
  // delegates here.
  async function runGenerate() {
    diffOutput.innerHTML = '';
    diffStatus.textContent = 'Generating…';

    let next;
    try { next = JSON.parse(configEditor.getValue()); }
    catch (e) { diffOutput.innerHTML = '<div class="err">Invalid JSON: ' + esc(e.message) + '</div>'; diffStatus.textContent = ''; return; }
    // Server computes nextIndex from _db_migrations; client just sends the config.
    lastDiffPayload = { config: next };

    try {
      const res = await fetch('./migrate/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(lastDiffPayload),
      });
      const data = await res.json();
      diffStatus.textContent = '';
      if (!res.ok) { diffOutput.innerHTML = '<div class="err">' + esc(data.error || 'HTTP ' + res.status) + '</div>'; return; }
      renderDiff(data);
    } catch (e) {
      diffOutput.innerHTML = '<div class="err">Request failed: ' + esc(e.message) + '</div>';
      diffStatus.textContent = '';
    }
  }
  $('generateBtn').addEventListener('click', runGenerate);

  function renderDiff(data) {
    const { migrations, changes, extraLogs } = data;

    if (!changes || (changes.create.length === 0 && changes.drop.length === 0 && changes.alter.length === 0)) {
      diffOutput.innerHTML = '<div class="ok">No changes. The edited config matches the running config.</div>';
      return;
    }

    const warns = (extraLogs || []).map(l => '<div class="warn">' + esc(l) + '</div>').join('');

    const createLines = (changes.create || []).map(t =>
      '<div class="diff-item diff-add">+ Table "' + esc(t.name) + '" (' + t.fields.length + ' field' + (t.fields.length === 1 ? '' : 's') + ')</div>'
    ).join('');
    const dropLines = (changes.drop || []).map(t =>
      '<div class="diff-item diff-drop">- Table "' + esc(t.name) + '"</div>'
    ).join('');
    const alterLines = (changes.alter || []).map(([n, p, d]) => {
      const sub = [];
      for (const f of d.create) sub.push('<div class="diff-sub diff-add">+ field "' + esc(f.name) + '" (' + esc(f.type) + ')</div>');
      for (const f of d.drop) sub.push('<div class="diff-sub diff-drop">- field "' + esc(f.name) + '"</div>');
      for (const [nn, pp] of d.alter) {
        const bits = [];
        if (nn.type !== pp.type) bits.push('type ' + esc(pp.type) + ' → ' + esc(nn.type));
        if ((nn.name || '') !== (pp.name || '')) bits.push('rename ' + esc(pp.name) + ' → ' + esc(nn.name));
        sub.push('<div class="diff-sub diff-mod">~ field "' + esc(nn.name) + '"' + (bits.length ? ' (' + bits.join(', ') + ')' : '') + '</div>');
      }
      for (const i of (d.indexes?.create || [])) sub.push('<div class="diff-sub diff-add">+ index ' + esc(JSON.stringify(i.fields)) + '</div>');
      for (const i of (d.indexes?.drop || [])) sub.push('<div class="diff-sub diff-drop">- index ' + esc(JSON.stringify(i.fields)) + '</div>');
      for (const t of (d.triggers?.create || [])) sub.push('<div class="diff-sub diff-add">+ trigger "' + esc(t.name || '') + '"</div>');
      for (const t of (d.triggers?.drop || [])) sub.push('<div class="diff-sub diff-drop">- trigger "' + esc(t.name || '') + '"</div>');
      if (d.fts) sub.push('<div class="diff-sub diff-mod">~ FTS index changed</div>');
      return '<div class="diff-item diff-mod">~ Table "' + esc(n.name) + '"</div>' + sub.join('');
    }).join('');

    const sqlFiles = (migrations || []).map(m =>
      '<details>' +
        '<summary>' +
          '<span class="caret">' + ICON_CARET + '</span>' +
          '<span class="name">' + esc(m.name) + '</span>' +
          '<span class="icon-btns">' +
            '<button class="icon-btn copy-btn" title="Copy SQL" onclick="event.stopPropagation(); event.preventDefault(); copySql(this)">' + ICON_COPY + '</button>' +
            '<button class="icon-btn" title="Download .sql" onclick="event.stopPropagation(); event.preventDefault(); downloadSql(this, &quot;' + esc(m.name) + '&quot;)">' + ICON_DOWNLOAD + '</button>' +
          '</span>' +
        '</summary>' +
        '<pre>' + esc(m.sql) + '</pre>' +
      '</details>'
    ).join('');

    const autoSql = (migrations || []).map(m => m.sql.trim()).join('\n\n') + ((migrations || []).length ? '' : '');

    diffOutput.innerHTML =
      warns +
      '<div class="panel" style="margin-top:12px"><h2>Changes</h2>' +
        (createLines || dropLines || alterLines) +
      '</div>' +
      '<div class="panel"><h2>Auto-generated SQL files (' + (migrations || []).length + ')</h2>' +
        '<p class="hint">Reference only — what teenybase would generate for this diff.</p>' +
        sqlFiles +
      '</div>' +
      '<div class="panel"><h2>SQL to apply</h2>' +
        '<p class="hint">Edit freely. If you change anything, the apply records it as a single custom migration (good for data migrations that must run atomically with schema changes — e.g. ADD COLUMN + UPDATE + DROP COLUMN). The prefix is assigned by the server at apply time; only the suffix is yours to name.</p>' +
        '<div class="actions" style="margin-bottom:8px">' +
          '<span class="group">' +
            '<label for="diffCustomName" style="margin:0">Name (used only if SQL is edited)</label>' +
            '<span class="name-group">' +
              '<span class="name-prefix" id="diffCustomNamePrefix">' + padIdx(nextIndex) + '_</span>' +
              '<input type="text" id="diffCustomName" value="custom.sql">' +
            '</span>' +
          '</span>' +
        '</div>' +
        '<div id="applyEditor" class="editor small"></div>' +
        '<div class="actions">' +
          '<button id="applyDiffBtn">Apply to D1</button>' +
          '<button id="resetSqlBtn" class="ghost">Reset to auto-generated</button>' +
          '<span class="status-msg" id="applyDiffStatus"></span>' +
        '</div>' +
      '</div>';

    // Initialize the apply editor with auto-generated SQL.
    // Previous Ace instance (if re-generating) is attached to a node that innerHTML just
    // wiped — destroy it explicitly so its window/document listeners unbind.
    if (window._applyEditor) { try { window._applyEditor.destroy() } catch {} }
    const applyEditor = ace.edit('applyEditor', { mode: 'ace/mode/sql', theme: 'ace/theme/tomorrow_night', fontSize: 13, showPrintMargin: false, tabSize: 2, useSoftTabs: true, wrap: true });
    window._applyEditor = applyEditor;
    applyEditor.setValue(autoSql, -1);

    $('resetSqlBtn').addEventListener('click', () => applyEditor.setValue(autoSql, -1));

    // Actually send the apply request. \`body\` = {config, customSql?, customName?, markAsApplied?, baselineVersion}.
    // Caller has already shown any necessary confirmation / diff modals.
    const sendApply = async (body) => {
      const btn = $('applyDiffBtn'); if (btn) btn.disabled = true;
      $('applyDiffStatus').textContent = 'Applying…';
      try {
        const res = await fetch('./migrate/apply', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        const result = await res.json();
        if (!res.ok) {
          const msg = result.code === 'DRIFT'
            ? result.error
            : ('Apply failed: ' + (result.error || 'HTTP ' + res.status));
          const errEl = document.createElement('div');
          errEl.className = 'err';
          errEl.textContent = msg;
          diffOutput.insertBefore(errEl, diffOutput.firstChild);
          $('applyDiffStatus').textContent = '';
          if (btn) btn.disabled = false;
          return;
        }
        const applied = result.applied || [];
        // Any advance (including data-only + mark-applied) means the bundled
        // config.js lacks the new version stamp — user must paste + redeploy.
        const versionAdvanced = typeof result.version === 'number' && result.version !== body.baselineVersion;
        const summary = applied.length
          ? 'Applied ' + applied.length + ' migration(s): ' + esc(applied.join(', ')) + '.'
          : 'Marked config as applied (no SQL ran).';
        const tail = versionAdvanced ? ' Copy the config into <code>config.js</code> and redeploy to keep things in sync.' : '';
        // innerHTML replacement detaches the applyEditor DOM node — destroy the Ace
        // instance so its window/document listeners release instead of leaking.
        if (window._applyEditor) { try { window._applyEditor.destroy() } catch {} window._applyEditor = null; }
        diffOutput.innerHTML = '<div class="ok">' + summary + tail + '</div>';
        await refreshStatus();
        if (versionAdvanced) {
          await openPasteConfigModal('D1 moved to version ' + result.version + '. Paste the JSON below into your worker\'s <code>config.js</code> and redeploy so its bundle advances too.');
        }
      } catch (e) {
        const s = $('applyDiffStatus'); if (s) s.textContent = '';
        const b = $('applyDiffBtn'); if (b) b.disabled = false;
        alert('Apply failed: ' + e.message);
      }
    };

    $('applyDiffBtn').addEventListener('click', () => {
      const editorSql = applyEditor.getValue().trim();
      const isEdited = editorSql !== autoSql.trim();
      const baselineVersion = data.version ?? null;

      // Unedited path: server computes auto migrations from the config diff.
      if (!isEdited) {
        const destructive = looksDestructive(migrations.map(m => m.sql).join('\n'));
        showModal({
          title: 'Apply ' + migrations.length + ' migration' + (migrations.length === 1 ? '' : 's') + ' to D1',
          bodyHtml:
            (destructive ? '<div class="destructive">⚠ Destructive operations (DROP / TRUNCATE). Data loss possible.</div>' : '') +
            '<p class="hint">After running, <code>$settings</code> advances to the edited config.</p>' +
            sqlBlocksFrom(migrations),
          destructive,
          onConfirm: () => sendApply({ config: lastDiffPayload.config, baselineVersion }),
        });
        return;
      }

      // Edited path: show a diff-style comparison modal first so the user confirms they
      // really meant to replace the auto-generated SQL. Then the usual confirm modal.
      const suffix = ($('diffCustomName').value || '').trim() || 'custom.sql';
      const finalSuffix = suffix.endsWith('.sql') ? suffix : suffix + '.sql';
      const customName = padIdx(nextIndex) + '_' + finalSuffix;
      const destructive = looksDestructive(editorSql);

      showModal({
        title: 'Review your edits vs auto-generated SQL',
        bodyHtml:
          '<p class="hint">You edited the SQL; it will be stored as one custom migration named <code>' + esc(customName) + '</code>. Review both versions before applying.</p>' +
          '<details open><summary><span class="name">Auto-generated (what teenybase would produce)</span></summary><pre>' + esc(autoSql) + '</pre></details>' +
          '<details open><summary><span class="name">Your edited SQL (what will run)</span></summary><pre>' + esc(editorSql) + '</pre></details>',
        destructive: false,
        onConfirm: () => {
          // Second confirm — same destructive treatment the unedited path gets.
          showModal({
            title: 'Apply custom SQL as "' + customName + '"',
            bodyHtml:
              (destructive ? '<div class="destructive">⚠ Destructive operations (DROP / TRUNCATE). Data loss possible.</div>' : '') +
              '<p class="hint">After running, <code>$settings</code> advances to the edited config.</p>' +
              sqlBlock(customName, editorSql),
            destructive,
            onConfirm: () => sendApply({
              config: lastDiffPayload.config,
              customSql: editorSql,
              customName,
              baselineVersion,
            }),
          });
        },
      });
    });
  }

  // ---------- Custom SQL ----------
  // User types only the suffix (e.g. \`backfill.sql\`); client prepends the NNNNN_ prefix
  // from /status.nextIndex so the full name is visible before apply. Server validates the
  // prefix; if it's stale (another apply landed), the server returns 409 DRIFT and the
  // user refreshes. Data-only: the config sent = current applied (no content change to
  // $settings, but apply still bumps version).
  $('customApplyBtn').addEventListener('click', async () => {
    const rawSuffix = $('customName').value.trim();
    const rawSql = sqlEditor.getValue().trim();
    if (!rawSuffix) { alert('Give the migration a suffix, e.g. my_fix.sql'); return; }
    if (!rawSql || isEmptyOrCommentsOnly(rawSql)) { alert('SQL body is empty.'); return; }

    const suffix = rawSuffix.endsWith('.sql') ? rawSuffix : (rawSuffix + '.sql');
    const customName = padIdx(nextIndex) + '_' + suffix;
    const destructive = looksDestructive(rawSql);
    const schematic = looksSchematic(rawSql);

    // Fetch a fresh applied snapshot + current version right before applying. The \`config\`
    // is the current applied (no content change, just runs SQL + bumps version); the
    // \`baselineVersion\` is the CAS token the server's apply will check against.
    let status;
    try {
      const r = await fetch('./migrate/status', { credentials: 'same-origin' });
      if (r.ok) status = await r.json();
    } catch {}
    if (!status || !status.applied) {
      alert('No applied config yet. Run a config-diff migration (Generate preview → Apply) first.');
      return;
    }

    showModal({
      title: 'Apply custom SQL as "' + customName + '"',
      bodyHtml:
        (schematic ? '<div class="warn">⚠ This SQL looks like a schema change (<code>CREATE</code>/<code>ALTER</code>/<code>DROP TABLE</code>, indexes, triggers). Schema changes belong in <strong>Schema migrations</strong>, not here — running it in Data-only means it won\'t be tracked against the config and replay-from-log may break. Cancel and use Schema migrations instead unless you know what you\'re doing.</div>' : '') +
        (destructive ? '<div class="destructive">⚠ Looks destructive (DROP / TRUNCATE / unguarded DELETE). Review carefully.</div>' : '') +
        '<p class="hint">The SQL below will run inside a transaction, then get recorded in <code>' + esc(MIGRATIONS_TABLE) + '</code> as <code>' + esc(customName) + '</code>. No change to <code>$settings</code> content.</p>' +
        '<pre>' + esc(rawSql) + '</pre>',
      destructive,
      onConfirm: async () => {
        customStatus.textContent = 'Applying…';
        try {
          const res = await fetch('./migrate/apply', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              config: status.applied,
              customSql: rawSql,
              customName,
              baselineVersion: status.version ?? null,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            // Same inline treatment as the diff panel: DRIFT gets its own banner,
            // other errors show "Apply failed". refreshStatus so the adornment's
            // NNNNN_ prefix updates to the new nextIndex before the user retries.
            const msg = data.code === 'DRIFT' ? data.error : ('Apply failed: ' + (data.error || 'HTTP ' + res.status));
            customStatus.textContent = msg;
            await refreshStatus();
            return;
          }
          customStatus.textContent = 'Applied: ' + (data.applied || []).join(', ');
          $('customName').value = '';
          sqlEditor.setValue('', -1);
          await refreshStatus();
          // Data-only apply still bumps $settings_version → bundled config.js is behind.
          if (typeof data.version === 'number' && data.version !== (status.version ?? null)) {
            await openPasteConfigModal('D1 moved to version ' + data.version + '. Paste the JSON below into your worker\'s <code>config.js</code> and redeploy so its bundle advances too.');
          }
        } catch (e) {
          customStatus.textContent = '';
          alert('Apply failed: ' + e.message);
        }
      },
    });
  });

  window.copySql = (btn) => {
    const pre = btn.closest('details').querySelector('pre');
    navigator.clipboard.writeText(pre.textContent).then(() => {
      btn.classList.add('copied'); btn.innerHTML = ICON_OK;
      setTimeout(() => { btn.classList.remove('copied'); btn.innerHTML = ICON_COPY; }, 1500);
    });
  };
  window.downloadSql = (btn, name) => {
    const pre = btn.closest('details').querySelector('pre');
    const blob = new Blob([pre.textContent], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    URL.revokeObjectURL(a.href);
  };

  refreshStatus();
</script>
</body>
</html>
`
}
