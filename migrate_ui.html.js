// Using String.raw so escape sequences like \n inside inline <script> code are NOT
// processed by the template literal (they'd break single-quoted JS strings in the browser).
// Caveat for editors: the template body must not contain unescaped backticks or "${" sequences.
export const MIGRATE_UI_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Teenybase — Migration Preview</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, system-ui, sans-serif; margin: 0; background: #0e0f13; color: #e5e7eb; }
  header { padding: 14px 20px; background: #16181d; border-bottom: 1px solid #2a2d33; display:flex; align-items:center; justify-content:space-between; }
  header h1 { margin: 0; font-size: 16px; font-weight: 600; }
  header .muted { color: #8b8f99; font-size: 13px; }
  main { max-width: 1100px; margin: 0 auto; padding: 20px; }
  label { display: block; font-size: 13px; color: #a1a5ad; margin-bottom: 6px; }
  #editor { width: 100%; min-height: 420px; border: 1px solid #2a2d33; border-radius: 6px; font-size: 12px; line-height: 1.5; }
  input[type=number] { background: #0a0b0e; color: #d4d7dd; border: 1px solid #2a2d33; border-radius: 6px; padding: 6px 8px; font-family: ui-monospace, monospace; font-size: 12px; width: 80px; }
  input[type=number]:focus { outline: none; border-color: #4a90e2; }
  .actions { margin: 14px 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .actions .group { display: flex; gap: 6px; align-items: center; color: #8b8f99; font-size: 13px; }
  button { background: #4a90e2; color: white; border: 0; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-weight: 500; }
  button:disabled { background: #2a2d33; cursor: not-allowed; }
  button.ghost { background: transparent; color: #a1a5ad; border: 1px solid #2a2d33; }
  .status { color: #8b8f99; font-size: 13px; }
  .panel { background: #16181d; border: 1px solid #2a2d33; border-radius: 6px; padding: 14px; margin-top: 14px; }
  .panel h2 { margin: 0 0 10px 0; font-size: 14px; font-weight: 600; color: #d4d7dd; }
  .warn { background: #3a2e14; border: 1px solid #6a5620; color: #f3d98b; padding: 10px 12px; border-radius: 6px; margin-bottom: 10px; font-size: 13px; }
  .err { background: #3a1e1e; border: 1px solid #6a3636; color: #ffb3b3; padding: 10px 12px; border-radius: 6px; margin-bottom: 10px; font-size: 13px; white-space: pre-wrap; font-family: ui-monospace, monospace; }
  .diff-item { padding: 6px 0; font-size: 13px; font-family: ui-monospace, monospace; }
  .diff-add { color: #7ee787; }
  .diff-drop { color: #ffa198; }
  .diff-mod { color: #f3d98b; }
  .diff-sub { padding-left: 24px; color: #a1a5ad; font-size: 12px; }
  details { margin: 8px 0; border: 1px solid #2a2d33; border-radius: 6px; background: #0a0b0e; }
  details summary { list-style: none; padding: 10px 12px; cursor: pointer; display: flex; align-items: center; gap: 10px; font-family: ui-monospace, monospace; font-size: 13px; color: #d4d7dd; user-select: none; }
  details summary::-webkit-details-marker { display: none; }
  details summary .caret { display: inline-block; transition: transform 0.15s; color: #8b8f99; }
  details[open] summary .caret { transform: rotate(90deg); }
  details summary .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  details summary .icon-btns { display: flex; gap: 6px; }
  .icon-btn { width: 30px; height: 28px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: transparent; border: 1px solid #2a2d33; border-radius: 4px; color: #a1a5ad; cursor: pointer; font-size: 14px; }
  .icon-btn:hover { background: #1a1d24; color: #e5e7eb; }
  .icon-btn.copied { color: #7ee787; border-color: #3a5a3e; }
  details pre { margin: 0; padding: 10px 12px; background: #0a0b0e; color: #c9d1d9; font-size: 12px; line-height: 1.5; overflow-x: auto; border-top: 1px solid #2a2d33; }
  .muted { color: #8b8f99; }
</style>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/css/ace.min.css">
<script src="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/src-min-noconflict/ace.js"></script>
<script src="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/src-min-noconflict/mode-json.js"></script>
<script src="https://cdn.jsdelivr.net/npm/ace-builds@1.32.7/src-min-noconflict/theme-tomorrow_night.js"></script>
</head>
<body>
<header>
  <h1>Teenybase — Migration Preview</h1>
  <span class="muted">Edit the config, click Generate. SQL is for you to apply in the D1 console.</span>
</header>
<main>
  <label>Current running config (edit in place to become the "next" config)</label>
  <div id="editor"></div>

  <div class="actions">
    <button id="generate">Generate migrations</button>
    <button id="reset" class="ghost">Reset to running config</button>
    <span class="group">
      <label for="startIndex" style="margin:0">Starting index</label>
      <input type="number" id="startIndex" min="0" value="0">
    </span>
    <span class="status" id="status"></span>
  </div>

  <div id="output"></div>
</main>

<script>
  const PREV_CONFIG = __PREV_CONFIG__;

  const $ = (id) => document.getElementById(id);
  const output = $('output');
  const status = $('status');
  const startIndexInput = $('startIndex');

  function pretty(obj) { return JSON.stringify(obj, null, 2); }

  const editor = ace.edit('editor', {
    mode: 'ace/mode/json',
    theme: 'ace/theme/tomorrow_night',
    fontSize: 12,
    showPrintMargin: false,
    tabSize: 2,
    useSoftTabs: true,
    wrap: false,
  });

  function resetEditor() {
    editor.setValue(pretty(PREV_CONFIG), -1);
  }
  resetEditor();

  $('reset').addEventListener('click', resetEditor);

  // Best-effort auto-populate starting index from the server (queries _db_migrations).
  fetch('./migrate/last-index', { credentials: 'same-origin' })
    .then(r => r.ok ? r.json() : null)
    .then(data => { if (data && typeof data.nextIndex === 'number') startIndexInput.value = data.nextIndex; })
    .catch(() => {});

  $('generate').addEventListener('click', async () => {
    output.innerHTML = '';
    status.textContent = 'Generating…';

    let next;
    try { next = JSON.parse(editor.getValue()); }
    catch (e) {
      output.innerHTML = '<div class="err">Invalid JSON: ' + escape(e.message) + '</div>';
      status.textContent = '';
      return;
    }

    const startIndex = Math.max(0, parseInt(startIndexInput.value, 10) || 0);

    try {
      const res = await fetch('./migrate/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ config: next, startIndex: startIndex }),
      });
      if (!res.ok) {
        const body = await res.text();
        output.innerHTML = '<div class="err">' + res.status + ' ' + res.statusText + '\n' + escape(body) + '</div>';
        status.textContent = '';
        return;
      }
      const data = await res.json();
      status.textContent = '';
      render(data);
    } catch (e) {
      output.innerHTML = '<div class="err">Request failed: ' + escape(e.message) + '</div>';
      status.textContent = '';
    }
  });

  function escape(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  const ICON_COPY = '&#x1F4CB;';      // clipboard
  const ICON_DOWNLOAD = '&#x2B07;';   // down arrow
  const ICON_CARET = '&#x25B6;';       // right-pointing triangle (rotates when open)

  function render(data) {
    const { migrations, changes, extraLogs } = data;

    if (!changes || (changes.create.length === 0 && changes.drop.length === 0 && changes.alter.length === 0)) {
      output.innerHTML = '<div class="panel"><h2>No changes</h2><p class="muted">The edited config is identical to the running config.</p></div>';
      return;
    }

    const warns = (extraLogs || []).map(l => '<div class="warn">' + escape(l) + '</div>').join('');

    const createLines = (changes.create || []).map(t =>
      '<div class="diff-item diff-add">+ Table "' + escape(t.name) + '" (' + t.fields.length + ' field' + (t.fields.length === 1 ? '' : 's') + ')</div>'
    ).join('');

    const dropLines = (changes.drop || []).map(t =>
      '<div class="diff-item diff-drop">- Table "' + escape(t.name) + '"</div>'
    ).join('');

    const alterLines = (changes.alter || []).map(([next, prev, detail]) => {
      const sub = [];
      for (const f of detail.create) sub.push('<div class="diff-sub diff-add">+ field "' + escape(f.name) + '" (' + escape(f.type) + ')</div>');
      for (const f of detail.drop) sub.push('<div class="diff-sub diff-drop">- field "' + escape(f.name) + '"</div>');
      for (const [n, p] of detail.alter) {
        const bits = [];
        if (n.type !== p.type) bits.push('type ' + escape(p.type) + ' → ' + escape(n.type));
        if ((n.name || '') !== (p.name || '')) bits.push('rename ' + escape(p.name) + ' → ' + escape(n.name));
        sub.push('<div class="diff-sub diff-mod">~ field "' + escape(n.name) + '"' + (bits.length ? ' (' + bits.join(', ') + ')' : '') + '</div>');
      }
      for (const i of (detail.indexes?.create || [])) sub.push('<div class="diff-sub diff-add">+ index ' + escape(JSON.stringify(i.fields)) + '</div>');
      for (const i of (detail.indexes?.drop || [])) sub.push('<div class="diff-sub diff-drop">- index ' + escape(JSON.stringify(i.fields)) + '</div>');
      for (const t of (detail.triggers?.create || [])) sub.push('<div class="diff-sub diff-add">+ trigger "' + escape(t.name || '') + '"</div>');
      for (const t of (detail.triggers?.drop || [])) sub.push('<div class="diff-sub diff-drop">- trigger "' + escape(t.name || '') + '"</div>');
      if (detail.fts) sub.push('<div class="diff-sub diff-mod">~ FTS index changed</div>');
      return '<div class="diff-item diff-mod">~ Table "' + escape(next.name) + '"</div>' + sub.join('');
    }).join('');

    const sqlFiles = (migrations || []).map(m =>
      '<details>' +
        '<summary>' +
          '<span class="caret">' + ICON_CARET + '</span>' +
          '<span class="name">' + escape(m.name) + '</span>' +
          '<span class="icon-btns">' +
            '<button class="icon-btn copy-btn" title="Copy SQL" onclick="event.stopPropagation(); event.preventDefault(); copySql(this)">' + ICON_COPY + '</button>' +
            '<button class="icon-btn" title="Download .sql" onclick="event.stopPropagation(); event.preventDefault(); downloadSql(this, &quot;' + escape(m.name) + '&quot;)">' + ICON_DOWNLOAD + '</button>' +
          '</span>' +
        '</summary>' +
        '<pre>' + escape(m.sql) + '</pre>' +
      '</details>'
    ).join('');

    output.innerHTML =
      warns +
      '<div class="panel"><h2>Changes</h2>' +
        (createLines || dropLines || alterLines || '<p class="muted">No structural changes.</p>') +
      '</div>' +
      '<div class="panel"><h2>SQL files (' + (migrations || []).length + ')</h2>' +
        '<p class="muted">Apply these in order via the D1 console.</p>' +
        sqlFiles +
      '</div>';
  }

  window.copySql = (btn) => {
    const pre = btn.closest('details').querySelector('pre');
    navigator.clipboard.writeText(pre.textContent).then(() => {
      btn.classList.add('copied');
      btn.innerHTML = '&#x2714;';
      setTimeout(() => { btn.classList.remove('copied'); btn.innerHTML = ICON_COPY; }, 1500);
    });
  };

  window.downloadSql = (btn, name) => {
    const pre = btn.closest('details').querySelector('pre');
    const blob = new Blob([pre.textContent], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  };
</script>
</body>
</html>
`;
