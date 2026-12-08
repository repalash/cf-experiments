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
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap">
<style>
  /* ---- Reset ---- */
  *, *::before, *::after { box-sizing: border-box; }
  * { margin: 0; }
  html { -moz-tab-size: 2; tab-size: 2; }
  html, body { height: 100%; }
  body { line-height: 1.5; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
  img, svg { display: block; }
  input, button, textarea, select { font: inherit; color: inherit; }
  button { background: none; border: 0; cursor: pointer; padding: 0; }
  a { color: inherit; text-decoration: none; }

  /* ---- Tokens: refined dev-tool palette on near-black, single amber accent ---- */
  :root {
    /* surface */
    --bg:         #0a0b0e;
    --bg-1:       #101217;
    --bg-2:       #07080a;
    --bg-3:       #16181f;

    /* hairlines */
    --line:       #1f2229;
    --line-strong:#2a2e36;

    /* text */
    --text:       #ebedf2;
    --dim:        #9196a0;
    --faint:      #5e626b;
    --muted:      #40444c;

    /* accent — the single demanding color; reserved for active state + primary action */
    --accent:     #ff8c42;
    --accent-ink: #1c0e05;
    --accent-soft:rgba(255,140,66,0.10);
    --accent-line:rgba(255,140,66,0.28);

    /* semantic */
    --ok:         #74e091;
    --ok-soft:    rgba(116,224,145,0.07);
    --ok-line:    rgba(116,224,145,0.22);
    --warn:       #e8c879;
    --warn-soft:  rgba(232,200,121,0.07);
    --warn-line:  rgba(232,200,121,0.22);
    --err:        #ff9a8f;
    --err-soft:   rgba(255,154,143,0.07);
    --err-line:   rgba(255,154,143,0.24);
    --danger:     #d85850;
    --link:       #8cc8ff;

    /* radii */
    --r-xs: 3px; --r-sm: 5px; --r-md: 8px; --r-lg: 12px;

    /* spacing rhythm */
    --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px; --s-5: 20px; --s-6: 28px; --s-7: 40px;

    /* type */
    --font-sans: 'IBM Plex Sans', ui-sans-serif, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif;
    --font-mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    --font-display: 'Instrument Serif', 'IBM Plex Serif', Georgia, serif;
    --fs-xs: 13px; --fs-sm: 14px; --fs-md: 15px; --fs-lg: 17px; --fs-xl: 19px;
    --fs-display: 28px;
  }

  /* ---- Base ---- */
  body {
    font-family: var(--font-sans);
    font-size: var(--fs-md);
    background: var(--bg);
    color: var(--text);
    font-feature-settings: "ss01", "cv11";
  }
  /* Single editorial touch: a one-pixel amber rule at the top edge. Entire UI's only decoration. */
  body::before {
    content: '';
    position: fixed; top: 0; left: 0; right: 0; height: 1px;
    background: linear-gradient(90deg, transparent, var(--accent) 22%, var(--accent) 78%, transparent);
    opacity: 0.55;
    z-index: 10;
    pointer-events: none;
  }
  code, pre { font-family: var(--font-mono); }
  code {
    font-size: 0.92em; padding: 1px 5px;
    background: var(--bg-3); border: 1px solid var(--line);
    border-radius: 3px; color: var(--text);
  }
  ::selection { background: rgba(255,140,66,0.3); color: var(--text); }
  :focus-visible { outline: 1px solid var(--accent); outline-offset: 1px; }

  /* ---- Site header — editorial wordmark, restrained meta ---- */
  header.site {
    padding: var(--s-6) var(--s-6) var(--s-5);
    border-bottom: 1px solid var(--line);
    display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-5);
  }
  header.site h1 {
    display: flex; align-items: baseline; gap: 14px;
    font-weight: 400;
  }
  header.site .brand {
    font-family: var(--font-display);
    font-size: var(--fs-display);
    letter-spacing: -0.01em;
    color: var(--text);
    line-height: 1;
    display: inline-flex; align-items: baseline; gap: 10px;
  }
  header.site .brand::before {
    content: ''; display: inline-block;
    width: 8px; height: 8px;
    background: var(--accent);
    border-radius: 1px;
    transform: translateY(-4px);
  }
  header.site .slash {
    color: var(--muted);
    font-family: var(--font-display);
    font-size: calc(var(--fs-display) - 4px);
    font-weight: 300;
    padding: 0 2px;
  }
  header.site .sub {
    font-family: var(--font-display);
    font-style: italic;
    font-size: calc(var(--fs-display) - 4px);
    color: var(--dim);
    letter-spacing: -0.005em;
  }
  header.site .meta {
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    text-transform: uppercase;
    letter-spacing: 0.18em;
    font-variant-numeric: tabular-nums;
  }

  main {
    max-width: 1080px; margin: 0 auto;
    padding: var(--s-6) var(--s-6) var(--s-7);
    display: flex; flex-direction: column; gap: var(--s-4);
  }

  /* ---- Panels ---- */
  .panel {
    background: var(--bg-1);
    border: 1px solid var(--line);
    border-radius: var(--r-md);
    padding: var(--s-5);
    display: flex; flex-direction: column; gap: var(--s-4);
  }
  .panel h2 {
    font-size: var(--fs-xs); font-weight: 600;
    color: var(--dim);
    text-transform: uppercase; letter-spacing: 0.14em;
    display: flex; align-items: center; gap: 10px;
    line-height: 1;
  }
  .panel h2::before {
    content: ''; display: inline-block;
    width: 4px; height: 12px; border-radius: 1px;
    background: var(--muted);
    transform: translateY(0);
  }
  #dangerPanel h2 { color: var(--danger); }
  #dangerPanel h2::before { background: var(--danger); }
  #syncPanel h2 { color: var(--warn); }
  #syncPanel h2::before { background: var(--warn); }

  .panel .hint {
    color: var(--dim); font-size: var(--fs-sm);
    max-width: 72ch; line-height: 1.6;
  }
  .panel .hint strong { color: var(--text); font-weight: 500; }

  /* ---- Stepped flow ---- */
  .step {
    padding: var(--s-5) 0;
    border-top: 1px solid var(--line);
    display: flex; flex-direction: column; gap: var(--s-3);
    transition: opacity 200ms ease;
  }
  .step:first-of-type { border-top: 0; padding-top: 0; }
  .step:last-of-type { padding-bottom: 0; }
  .step.pending { opacity: 0.42; }
  .step.pending input, .step.pending button, .step.pending .editor, .step.pending details { pointer-events: none; }

  .step-header { display: flex; align-items: center; gap: var(--s-3); margin-bottom: 2px; }
  .step-num {
    display: inline-flex; align-items: center; justify-content: center;
    width: 24px; height: 24px; border-radius: 50%;
    background: transparent; border: 1px solid var(--line-strong);
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: var(--fs-xs); font-weight: 500;
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
    transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
  }
  .step-num.active {
    background: var(--accent); color: var(--accent-ink); border-color: var(--accent);
  }
  .step-title {
    font-size: var(--fs-xs); font-weight: 600; color: var(--dim);
    text-transform: uppercase; letter-spacing: 0.14em;
  }
  #migratePanel { gap: 0; }
  #migratePanel > .step:first-of-type { margin-top: var(--s-4); }
  #migratePanel .step .hint { margin-top: 0; }

  /* ---- Diff box ---- */
  #diffOutput { display: flex; flex-direction: column; gap: var(--s-3); }
  #diffOutput:empty { display: none; }
  #diffOutput .diff-box {
    background: var(--bg-2);
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    padding: var(--s-3) var(--s-4);
  }
  #diffOutput .diff-box h3 {
    font-size: var(--fs-xs); font-weight: 600; color: var(--faint);
    text-transform: uppercase; letter-spacing: 0.14em;
    margin-bottom: var(--s-3);
  }

  /* ---- Diff items — dense monospace catalog ---- */
  .diff-item {
    padding: 3px 0;
    font-family: var(--font-mono);
    font-size: var(--fs-sm); line-height: 1.45;
    color: var(--dim);
  }
  .diff-add  { color: var(--ok); }
  .diff-drop { color: var(--err); }
  .diff-mod  { color: var(--warn); }
  .diff-sub  {
    padding-left: var(--s-6);
    font-family: var(--font-mono); font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--faint);
  }
  .diff-sub.diff-add { color: var(--ok); }
  .diff-sub.diff-drop { color: var(--err); }
  .diff-sub.diff-mod { color: var(--warn); }

  /* ---- Form controls ---- */
  label {
    display: block; font-size: var(--fs-xs);
    color: var(--dim); letter-spacing: 0.02em;
  }
  .editor {
    width: 100%; min-height: 360px;
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    font-size: var(--fs-xs); line-height: 1.55;
    overflow: hidden;
  }
  .editor.small { min-height: 220px; }

  input[type=text] {
    background: var(--bg-2); color: var(--text);
    border: 1px solid var(--line-strong);
    border-radius: var(--r-sm);
    padding: 6px 10px;
    font-size: var(--fs-sm);
    font-family: var(--font-mono);
    min-width: 240px;
    transition: border-color 120ms ease, box-shadow 120ms ease;
  }
  input[type=text]:focus {
    outline: none; border-color: var(--accent);
    box-shadow: 0 0 0 1px rgba(255,140,66,0.35);
  }

  .name-group { display: inline-flex; align-items: stretch; gap: 0; }
  .name-prefix {
    font-family: var(--font-mono); font-size: var(--fs-xs);
    padding: 6px 10px;
    background: var(--bg-3); color: var(--faint);
    border: 1px solid var(--line-strong); border-right: 0;
    border-radius: var(--r-sm) 0 0 var(--r-sm);
    display: inline-flex; align-items: center;
    font-variant-numeric: tabular-nums;
  }
  .name-group > input[type=text] {
    border-top-left-radius: 0; border-bottom-left-radius: 0;
    min-width: 180px; border-left: 0;
  }

  /* ---- Buttons ---- */
  .actions {
    display: flex; gap: var(--s-2); align-items: center; flex-wrap: wrap;
    margin-top: 2px;
  }
  .actions .group {
    display: flex; gap: var(--s-2); align-items: center;
    color: var(--dim); font-size: var(--fs-sm);
  }

  button {
    background: var(--accent); color: var(--accent-ink);
    padding: 8px 16px; border-radius: var(--r-sm);
    font-size: var(--fs-sm); font-weight: 500;
    transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
  }
  button:hover { background: #ffa362; }
  button:focus-visible { outline: none; box-shadow: 0 0 0 1px var(--bg), 0 0 0 3px rgba(255,140,66,0.45); }
  button:disabled {
    background: transparent; cursor: not-allowed;
    color: var(--muted);
    border: 1px solid var(--line);
  }
  button.ghost {
    background: transparent; color: var(--dim);
    border: 1px solid var(--line-strong);
    padding: 7px 15px;
  }
  button.ghost:hover { background: var(--bg-3); color: var(--text); }
  button.ghost:disabled { background: transparent; color: var(--muted); border-color: var(--line); }
  button.danger { background: var(--danger); color: #fff8f7; }
  button.danger:hover { background: #e46961; }

  .status-msg {
    color: var(--dim); font-size: var(--fs-sm);
    font-variant-numeric: tabular-nums;
  }

  /* ---- Banners ---- */
  .warn, .err, .ok {
    padding: 10px 12px;
    border-radius: var(--r-sm);
    font-size: var(--fs-sm); line-height: 1.5;
    border: 1px solid transparent;
  }
  .warn { background: var(--warn-soft); border-color: var(--warn-line); color: var(--warn); }
  .err  { background: var(--err-soft);  border-color: var(--err-line);  color: var(--err); white-space: pre-wrap; }
  .err strong { display: block; color: var(--err); font-weight: 500; margin-bottom: 3px; letter-spacing: 0.01em; }
  .ok   { background: var(--ok-soft);   border-color: var(--ok-line);   color: var(--ok); }

  /* ---- Disclosure <details> ---- */
  details {
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    background: var(--bg-2);
  }
  details + details { margin-top: var(--s-1); }
  details summary {
    list-style: none;
    padding: 9px 12px;
    cursor: pointer;
    display: flex; align-items: center; gap: var(--s-3);
    font-size: var(--fs-sm);
    color: var(--dim); user-select: none;
    transition: background 120ms ease, color 120ms ease;
  }
  details summary:hover { background: var(--bg-3); color: var(--text); }
  details summary .name {
    font-family: var(--font-mono); font-size: var(--fs-xs);
    color: var(--text);
    flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  details summary::-webkit-details-marker { display: none; }
  details summary .caret {
    display: inline-block; transition: transform 160ms ease;
    color: var(--muted); font-size: 10px; line-height: 1;
  }
  details[open] summary .caret { transform: rotate(90deg); color: var(--dim); }
  details summary .icon-btns { display: flex; gap: 3px; }
  .icon-btn {
    width: 28px; height: 26px; display: inline-flex; align-items: center; justify-content: center;
    background: transparent; border: 1px solid var(--line-strong); border-radius: var(--r-xs);
    color: var(--faint); font-size: var(--fs-sm);
    transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
  }
  .icon-btn:hover { background: var(--bg-3); color: var(--text); }
  .icon-btn.copied { color: var(--ok); border-color: var(--ok-line); }
  details pre {
    margin: 0;
    padding: 12px 14px;
    background: var(--bg-2);
    color: var(--dim);
    font-size: var(--fs-xs);
    line-height: 1.6;
    overflow-x: auto;
    border-top: 1px solid var(--line);
  }

  /* ---- Status chips — dot indicator instead of full color fill ---- */
  .status-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .status-row .item {
    display: inline-flex; align-items: center; gap: 8px;
    font-size: var(--fs-sm);
    font-weight: 500;
    line-height: 1;
    padding: 8px 13px 8px 11px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: transparent;
    color: var(--dim);
    font-variant-numeric: tabular-nums;
    transition: border-color 120ms ease, color 120ms ease;
  }
  .status-row .item::before {
    content: '';
    width: 6px; height: 6px; border-radius: 50%;
    background: var(--muted);
    flex-shrink: 0;
  }
  .status-row .item.ok  { color: var(--ok); border-color: var(--ok-line); }
  .status-row .item.ok::before  { background: var(--ok); box-shadow: 0 0 6px rgba(116,224,145,0.4); }
  .status-row .item.bad { color: var(--err); border-color: var(--err-line); }
  .status-row .item.bad::before { background: var(--err); box-shadow: 0 0 6px rgba(255,154,143,0.4); }

  /* ---- Routes — cataloged with left rule ---- */
  .routes {
    display: flex; flex-direction: column; gap: 3px;
    font-size: var(--fs-sm);
    border-left: 1px solid var(--line);
    padding-left: var(--s-3);
    margin-top: 2px;
  }
  .routes .route { display: flex; gap: var(--s-3); align-items: baseline; line-height: 1.8; }
  .routes .label {
    color: var(--faint);
    width: 84px; flex-shrink: 0;
    font-weight: 500; text-transform: uppercase;
    font-size: var(--fs-xs); letter-spacing: 0.14em;
    font-family: var(--font-mono);
  }
  .routes a {
    color: var(--link); font-family: var(--font-mono); font-size: var(--fs-sm);
    border-bottom: 1px dashed transparent; transition: border-color 120ms ease;
  }
  .routes a:hover { border-bottom-color: var(--link); }
  .routes .tmpl {
    color: var(--dim); font-family: var(--font-mono);
    font-size: var(--fs-sm); overflow-wrap: anywhere; line-height: 1.7;
  }

  /* ---- File list (auto-generated migration filenames in step 3) ---- */
  .file-list {
    list-style: none; padding: 0;
    display: flex; flex-direction: column; gap: 2px;
    margin-top: var(--s-1);
  }
  .file-list li {
    font-family: var(--font-mono); font-size: var(--fs-xs);
    color: var(--text); line-height: 1.6;
    padding: 4px 10px 4px 0;
    display: flex; align-items: baseline; gap: var(--s-2);
  }
  .file-list li::before {
    content: '+'; color: var(--ok);
    font-family: var(--font-mono); font-size: var(--fs-xs);
    flex-shrink: 0;
  }

  /* ---- Sync panel list — tighter reading rhythm ---- */
  #syncPanel ul {
    list-style: none; padding: 0;
    display: flex; flex-direction: column; gap: var(--s-2);
    font-size: var(--fs-sm);
  }
  #syncPanel ul li {
    color: var(--dim); line-height: 1.55;
    padding-left: var(--s-4); position: relative;
  }
  #syncPanel ul li::before {
    content: ''; position: absolute;
    left: 0; top: 11px;
    width: 6px; height: 1px;
    background: var(--line-strong);
  }
  #syncPanel ul li strong { color: var(--text); font-weight: 500; }

  /* ---- Modal ---- */
  .modal-backdrop {
    position: fixed; inset: 0; z-index: 1000;
    display: none; align-items: center; justify-content: center; padding: var(--s-5);
    background: rgba(4,5,7,0.76);
    backdrop-filter: blur(8px);
    animation: modalFadeIn 160ms ease-out;
  }
  .modal-backdrop.open { display: flex; }
  .modal {
    background: var(--bg-1);
    border: 1px solid var(--line-strong);
    border-radius: var(--r-md);
    width: 100%; max-width: 920px; max-height: 82vh;
    display: flex; flex-direction: column;
    overflow: hidden;
    box-shadow:
      0 30px 60px -16px rgba(0,0,0,0.8),
      0 0 0 1px rgba(255,140,66,0.05);
    animation: modalSlideUp 220ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  @keyframes modalFadeIn { from { opacity: 0; } to { opacity: 1; } }
  @keyframes modalSlideUp {
    from { opacity: 0; transform: translateY(8px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  .modal > header {
    padding: var(--s-4) var(--s-5);
    border-bottom: 1px solid var(--line);
    position: relative;
  }
  .modal > header::before {
    content: ''; position: absolute; top: 0; left: 0;
    width: 28px; height: 1px; background: var(--accent);
  }
  .modal > header h2 {
    font-size: var(--fs-md); font-weight: 500;
    letter-spacing: -0.005em;
    color: var(--text);
  }
  .modal .body {
    padding: var(--s-4) var(--s-5);
    overflow: auto; flex: 1;
    display: flex; flex-direction: column; gap: var(--s-3);
  }
  .modal > footer {
    padding: var(--s-3) var(--s-5);
    border-top: 1px solid var(--line);
    background: var(--bg-2);
    display: flex; gap: var(--s-2); justify-content: flex-end;
  }
  .modal pre {
    background: var(--bg-2); border: 1px solid var(--line); border-radius: var(--r-sm);
    padding: 12px 14px; color: var(--dim);
    font-family: var(--font-mono); font-size: var(--fs-xs); line-height: 1.6;
    overflow: auto; max-height: 320px;
  }
  .modal .destructive {
    background: var(--err-soft); border: 1px solid var(--err-line); color: var(--err);
    padding: 10px 12px; border-radius: var(--r-sm); font-size: var(--fs-sm);
  }

  /* ---- Ace overrides so it blends cleanly ---- */
  .editor, .ace_editor {
    border-radius: var(--r-sm);
    font-family: var(--font-mono) !important;
  }
  .ace_editor { background: var(--bg-2) !important; }
  .ace_editor .ace_gutter { background: var(--bg-2) !important; border-right: 1px solid var(--line) !important; color: var(--muted) !important; }
  .ace_editor .ace_cursor { color: var(--accent) !important; }
  .ace_editor .ace_marker-layer .ace_selection { background: rgba(255,140,66,0.15) !important; }

  [hidden] { display: none !important; }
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
  <h1>
    <span class="brand">teenybase</span>
    <span class="slash">/</span>
    <span class="sub">migrations</span>
  </h1>
  <span class="meta">admin console</span>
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
    <ul>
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

  <!-- Migrate -->
  <div class="panel" id="migratePanel">
    <h2>Migrate</h2>

    <!-- Step 1: Edit config -->
    <div class="step" id="step1">
      <div class="step-header">
        <span class="step-num active">1</span>
        <span class="step-title">Edit config</span>
      </div>
      <p class="hint">Edit the config below. Click <strong>Generate preview</strong> to see the auto-generated migrations.</p>
      <div id="configEditor" class="editor"></div>
      <div class="actions">
        <button id="generateBtn">Generate preview</button>
        <button id="resetConfigBtn" class="ghost">Reset config</button>
        <span class="status-msg" id="diffStatus"></span>
      </div>
    </div>

    <!-- Step 2: Review -->
    <div class="step pending" id="step2">
      <div class="step-header">
        <span class="step-num">2</span>
        <span class="step-title">Review generated SQL</span>
      </div>
      <div id="diffOutput"></div>
      <div id="sqlReview" class="hidden">
        <label>SQL to apply</label>
        <div id="applyEditor" class="editor small"></div>
        <div class="actions">
          <button id="resetSqlBtn" class="ghost">Reset to auto-generated</button>
        </div>
      </div>
    </div>

    <!-- Step 3: Apply -->
    <div class="step pending" id="step3">
      <div class="step-header">
        <span class="step-num">3</span>
        <span class="step-title">Apply</span>
      </div>
      <div id="autoFileList" hidden>
        <label>Files to create</label>
        <ul class="file-list" id="autoFileListItems"></ul>
      </div>
      <div class="actions">
        <span class="group" id="customNameGroup" hidden>
          <label for="customName" style="margin:0">Name</label>
          <span class="name-group">
            <span class="name-prefix" id="customNamePrefix">10000_</span>
            <input type="text" id="customName" placeholder="custom.sql">
          </span>
        </span>
        <button id="applyBtn" disabled>Apply to D1</button>
        <span class="status-msg" id="applyStatus"></span>
      </div>
      <div id="applyError"></div>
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
  // Next NNNNN_ prefix for the next user migration, refreshed from /status. Server
  // validates on apply; stale values produce 409 DRIFT.
  let nextIndex = 10000;
  const padIdx = (n) => String(n).padStart(5, '0');

  const pretty = (obj) => JSON.stringify(obj, null, 2);
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const matchesAny = (sql, re) => String(sql).split(/\r?\n/).some(line => re.test(line));
  const looksDestructive = (sql) => matchesAny(sql, /(^|\W)(DROP\s+(TABLE|COLUMN|INDEX|VIEW|TRIGGER)|ALTER\s+TABLE\s+\w+\s+DROP|TRUNCATE|DELETE\s+FROM)/i);
  const isEmptyOrCommentsOnly = (sql) =>
    String(sql).split(/\r?\n/).every(l => { const t = l.trim(); return !t || t.startsWith('--'); });
  const sqlBlock = (name, sql) =>
    '<details open><summary>' + esc(name) + '</summary><pre>' + esc(sql) + '</pre></details>';
  const sqlBlocksFrom = (entries) => entries.map(m => sqlBlock(m.name, m.sql)).join('');

  const ICON_COPY = '&#x1F4CB;';
  const ICON_DOWNLOAD = '&#x2B07;';
  const ICON_CARET = '&#x25B6;';
  const ICON_OK = '&#x2714;';

  const configEditor = ace.edit('configEditor', { mode: 'ace/mode/json', theme: 'ace/theme/tomorrow_night', fontSize: 12, showPrintMargin: false, tabSize: 2, useSoftTabs: true, wrap: false });
  configEditor.setValue(pretty(PREV_CONFIG), -1);
  $('resetConfigBtn').addEventListener('click', () => configEditor.setValue(pretty(PREV_CONFIG), -1));

  $('syncBtn').addEventListener('click', async () => {
    configEditor.setValue(pretty(IMPORTED_CONFIG), -1);
    await runGenerate();
    $('step2').scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      const prefixEl = $('customNamePrefix'); if (prefixEl) prefixEl.textContent = padIdx(nextIndex) + '_';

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

  // ---------- Stepped migrate flow ----------
  // step1 always active. step2 activates on Generate. step3 activates when applyEditor has
  // non-comment SQL. applyEditor holds auto-generated SQL (if schema changed) OR serves as
  // the sole input for data-only SQL (when config is unchanged). Apply picks auto path
  // (server-named multi-file) when SQL matches the auto-generated output, else custom path
  // (single user-named migration).
  const DATA_ONLY_PLACEHOLDER = '-- No schema changes. Type data-only SQL here (backfill / seed / fix), e.g.:\n-- UPDATE users SET role = \'user\' WHERE role IS NULL;\n';
  let lastDiffPayload = null;
  let lastDiffData = null;
  let autoSql = '';
  let step2Active = false;

  function updateStepUI() {
    const step2 = $('step2'), step3 = $('step3');
    const n2 = step2.querySelector('.step-num'), n3 = step3.querySelector('.step-num');
    step2.classList.toggle('pending', !step2Active);
    n2.classList.toggle('active', step2Active);

    const applySql = (window._applyEditor?.getValue() || '').trim();
    const hasSql = applySql && !isEmptyOrCommentsOnly(applySql);
    const step3Active = step2Active && hasSql;
    step3.classList.toggle('pending', !step3Active);
    n3.classList.toggle('active', step3Active);
    $('applyBtn').disabled = !step3Active;

    // Auto path (unedited auto SQL + schema migrations present): show the file list the
    // server will generate. Custom path (user edited OR typed data-only SQL): show the name input.
    const isEdited = hasSql && applySql !== autoSql.trim();
    const autoMigrations = lastDiffData?.migrations || [];
    const showAutoList = step3Active && !isEdited && autoMigrations.length > 0;
    $('customNameGroup').hidden = !isEdited;
    $('autoFileList').hidden = !showAutoList;
  }

  async function runGenerate() {
    $('diffOutput').innerHTML = '';
    $('diffStatus').textContent = 'Generating…';
    let next;
    try { next = JSON.parse(configEditor.getValue()); }
    catch (e) {
      $('diffOutput').innerHTML = '<div class="err">Invalid JSON: ' + esc(e.message) + '</div>';
      $('diffStatus').textContent = '';
      return;
    }
    lastDiffPayload = { config: next };
    try {
      const res = await fetch('./migrate/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(lastDiffPayload),
      });
      const data = await res.json();
      $('diffStatus').textContent = '';
      if (!res.ok) {
        $('diffOutput').innerHTML = '<div class="err">' + esc(data.error || 'HTTP ' + res.status) + '</div>';
        return;
      }
      renderDiff(data);
    } catch (e) {
      $('diffOutput').innerHTML = '<div class="err">Request failed: ' + esc(e.message) + '</div>';
      $('diffStatus').textContent = '';
    }
  }
  $('generateBtn').addEventListener('click', runGenerate);

  function renderDiff(data) {
    const { migrations, changes, extraLogs } = data;
    lastDiffData = data;
    const noChanges = !changes || (changes.create.length === 0 && changes.drop.length === 0 && changes.alter.length === 0);

    const warns = (extraLogs || []).map(l => '<div class="warn">' + esc(l) + '</div>').join('');

    if (noChanges) {
      $('diffOutput').innerHTML = warns + '<div class="ok">No schema changes detected. Type data-only SQL (backfill / seed / fix) into the editor below to run a data-only migration, or edit the config above to change the schema.</div>';
      autoSql = '';
    } else {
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

      autoSql = (migrations || []).map(m => m.sql.trim()).join('\n\n');
      $('diffOutput').innerHTML = warns +
        '<div class="diff-box"><h3>Changes</h3>' + createLines + dropLines + alterLines + '</div>';
    }

    // Populate the auto-file-list in step 3. updateStepUI() handles visibility.
    $('autoFileListItems').innerHTML = (migrations || [])
      .map(m => '<li>' + esc(m.name) + '</li>').join('');

    // Init/reset the apply editor. When there are no schema changes, seed with the
    // data-only placeholder so the editor isn't blank — isEmptyOrCommentsOnly() keeps
    // step 3 disabled until the user writes real SQL.
    $('sqlReview').classList.remove('hidden');
    if (window._applyEditor) { try { window._applyEditor.destroy() } catch {} }
    const applyEditor = ace.edit('applyEditor', { mode: 'ace/mode/sql', theme: 'ace/theme/tomorrow_night', fontSize: 13, showPrintMargin: false, tabSize: 2, useSoftTabs: true, wrap: true });
    window._applyEditor = applyEditor;
    applyEditor.setValue(autoSql || DATA_ONLY_PLACEHOLDER, -1);
    applyEditor.getSession().on('change', updateStepUI);

    step2Active = true;
    updateStepUI();
  }

  $('resetSqlBtn').addEventListener('click', () => {
    if (window._applyEditor) window._applyEditor.setValue(autoSql || DATA_ONLY_PLACEHOLDER, -1);
  });

  async function sendApply(body) {
    const btn = $('applyBtn'); btn.disabled = true;
    $('applyStatus').textContent = 'Applying…';
    $('applyError').innerHTML = '';
    try {
      const res = await fetch('./migrate/apply', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) {
        const label = result.code === 'DRIFT' ? 'Drift detected' : 'Apply failed';
        const detail = result.error || ('HTTP ' + res.status);
        $('applyStatus').textContent = '';
        $('applyError').innerHTML = '<div class="err"><strong>' + label + '</strong>\n' + esc(detail) + '</div>';
        btn.disabled = false;
        return;
      }
      const applied = result.applied || [];
      const versionAdvanced = typeof result.version === 'number' && result.version !== body.baselineVersion;
      const summary = applied.length
        ? 'Applied ' + applied.length + ' migration(s): ' + esc(applied.join(', ')) + '.'
        : 'Marked config as applied (no SQL ran).';
      $('applyStatus').innerHTML = summary;
      // Reset step 2/3 state — user starts fresh for next migration.
      if (window._applyEditor) { try { window._applyEditor.destroy() } catch {} window._applyEditor = null; }
      $('sqlReview').classList.add('hidden');
      $('diffOutput').innerHTML = '';
      $('autoFileListItems').innerHTML = '';
      $('customName').value = '';
      autoSql = ''; step2Active = false; lastDiffData = null;
      await refreshStatus();
      updateStepUI();
      if (versionAdvanced) {
        await openPasteConfigModal('D1 moved to version ' + result.version + '. Paste the JSON below into your worker\'s <code>config.js</code> and redeploy so its bundle advances too.');
      }
    } catch (e) {
      $('applyStatus').textContent = '';
      $('applyError').innerHTML = '<div class="err"><strong>Request failed</strong>\n' + esc(e.message) + '</div>';
      btn.disabled = false;
    }
  }

  $('applyBtn').addEventListener('click', () => {
    if (!lastDiffData) return;
    const applySql = (window._applyEditor?.getValue() || '').trim();
    const hasSql = applySql && !isEmptyOrCommentsOnly(applySql);
    if (!hasSql) return;
    const isEdited = applySql !== autoSql.trim();
    const baselineVersion = lastDiffData.version ?? null;

    if (!isEdited) {
      // Auto path: unedited auto SQL. Server computes multi-file from config diff.
      const migrations = lastDiffData.migrations || [];
      const destructive = looksDestructive(autoSql);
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

    // Custom path: user wrote or edited SQL → one named migration.
    const suffix = ($('customName').value || '').trim() || 'custom.sql';
    const finalSuffix = suffix.endsWith('.sql') ? suffix : suffix + '.sql';
    const customName = padIdx(nextIndex) + '_' + finalSuffix;
    const destructive = looksDestructive(applySql);

    showModal({
      title: 'Apply custom SQL as "' + customName + '"',
      bodyHtml:
        (destructive ? '<div class="destructive">⚠ Destructive operations (DROP / TRUNCATE). Data loss possible.</div>' : '') +
        '<p class="hint">Runs as one named migration. <code>$settings</code> advances to the edited config.</p>' +
        sqlBlock(customName, applySql),
      destructive,
      onConfirm: () => sendApply({
        config: lastDiffPayload.config,
        customSql: applySql,
        customName,
        baselineVersion,
      }),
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
