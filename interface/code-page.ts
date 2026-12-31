/**
 * The Code page (/code): the code files, an editor with line numbers and colours, and Run. The same files the AI and the
 * chat commands use (workbench/code-files.ts). And CODE_BLOCKS_CLIENT_JS, the chat's button for code in a reply.
 *
 * A program runs in the sandbox on the server. A web page (.html) is shown here instead, in a frame of its own that can
 * reach neither this page nor the network. Everything from a file or a run is set as text, never as markup.
 */

/** What a shown web page may do: its own inline script and style, and no request to anywhere. */
const FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:";

/** How the chat hands a piece of code to this page: localStorage under this key, { name, text }. */
const HANDOVER = 'nc-code-open';

export const CODE_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Code</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; }
  main { position:relative; z-index:2; max-width:1280px; margin:0 auto; padding:24px 16px 60px; display:grid; gap:14px; grid-template-columns:260px minmax(0,1fr); align-items:start; }
  header { grid-column:1/-1; display:flex; align-items:center; gap:14px; padding:0 8px; }
  h1 { font-size:22px; margin:0; } h2 { font-size:17px; margin:0; overflow-wrap:anywhere; }
  a.nc-btn { text-decoration:none; display:inline-flex; align-items:center; justify-content:center; }
  .panel { padding:18px; border-radius:32px; display:grid; grid-template-columns:minmax(0,1fr); gap:12px; min-width:0; }
  .main { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; min-width:0; }
  .line { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  .grow { flex:1 1 100px; min-width:0; }
  .note { font-size:13px; line-height:1.5; }
  .nc-btn { padding:7px 14px; font-size:14px; } .nc-input { padding:8px 14px; font-size:14px; box-sizing:border-box; }
  .nc-btn.on { background:rgba(185,185,185,.28); border-color:rgba(185,185,185,.7); }
  .list { display:grid; grid-template-columns:minmax(0,1fr); gap:6px; } .list .nc-btn { text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .editor { display:flex; height:min(52vh,560px); border-radius:24px; overflow:hidden; border:1px solid rgba(235,235,235,.2); background:rgba(0,0,0,.45); }
  .editor:focus-within { border-color:rgba(185,185,185,.6); }
  .editor pre, .editor textarea { margin:0; padding:12px 14px; border:0; font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; letter-spacing:0; white-space:pre; tab-size:4; }
  #gutter { padding-right:4px; text-align:right; color:rgba(240,240,240,.35); user-select:none; overflow:hidden; flex:none; }
  .sheet { position:relative; flex:1; min-width:0; }
  .sheet pre, .sheet textarea { position:absolute; inset:0; width:100%; height:100%; box-sizing:border-box; overflow:auto; }
  #paint { overflow:hidden; pointer-events:none; color:#d2d2d2; }
  #text { background:transparent; color:transparent; caret-color:#f0f0f0; outline:0; resize:none; } #text::selection { background:rgba(185,185,185,.35); }
  .k { color:#fff; text-shadow:0 0 .4px #fff; } .s { color:#a9d3b6; } .c { color:rgba(240,240,240,.45); } .n { color:#c4b9d6; }
  #input { width:100%; min-height:44px; border-radius:20px; resize:vertical; font-family:ui-monospace, monospace; font-size:13px; }
  .out { margin:0; padding:12px 16px; border-radius:24px; border:1px solid rgba(235,235,235,.14); background:rgba(0,0,0,.35); font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; white-space:pre-wrap; overflow-wrap:anywhere; max-height:50vh; overflow:auto; }
  iframe { width:100%; height:50vh; border:1px solid rgba(235,235,235,.14); border-radius:24px; background:#fff; }
  #status { font-size:14px; flex:1; } .bad { color:#ff9aa8; } .ok { color:#8fe3a8; }
  [hidden] { display:none !important; }
  @media (max-width: 760px) { main { grid-template-columns:minmax(0,1fr); padding:14px 10px 40px; } }
</style>
</head>
<body class="nc-soft">
<main>
  <header><a class="nc-btn" href="/">Chat</a><h1>Code</h1><div id="status" class="nc-dim" role="status"></div></header>
  <section class="nc-glass panel" aria-label="Your code files">
    <div id="files" class="list"></div>
    <form id="newfile" class="line"><input class="nc-input grow" id="newname" maxlength="80" placeholder="hello.py" aria-label="Name of the new file"><button class="nc-btn primary">Make</button></form>
    <div id="deleted" class="list"></div>
    <div class="nc-dim note">.py, .js, .ts and .sh files run, and .html files are shown. Kept on this computer. The AI can use them too: write <b>code help</b> in chat.</div>
    <div class="list"><button class="nc-btn" id="switch" role="switch" hidden></button><div class="nc-dim note" id="switchnote"></div></div>
  </section>
  <div class="main" id="main" hidden>
    <section class="nc-glass panel">
      <div class="line"><h2 id="name" class="grow"></h2><button class="nc-btn primary" id="run">Run</button><button class="nc-btn" id="save">Save</button><button class="nc-btn" id="undo">Undo save</button><button class="nc-btn" id="copy">Copy</button><button class="nc-btn" id="delete">Delete</button></div>
      <div class="editor"><pre id="gutter" aria-hidden="true"></pre><div class="sheet"><pre id="paint" aria-hidden="true"></pre><textarea id="text" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" aria-label="Code"></textarea></div></div>
      <details id="inputbox"><summary class="nc-dim note">What the program reads as input</summary><textarea id="input" class="nc-input" spellcheck="false" aria-label="What the program reads as input"></textarea></details>
      <div class="nc-dim note">Ctrl+Enter runs it, Ctrl+S saves it.</div>
    </section>
    <section class="nc-glass panel" id="result" hidden aria-label="What came out">
      <div class="line"><h2 class="grow">What came out</h2><span id="how" class="nc-dim note"></span></div>
      <div id="out" class="list" aria-live="polite"></div>
    </section>
  </div>
</main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var files = [], open = null, base = '', runs = { on: false, fixed: false }, running = false;
  var area = $('text');
  function status(t, kind) { $('status').textContent = t || ''; $('status').className = kind || 'nc-dim'; }
  function fail(e) { status(e.message, 'bad'); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function button(text, fn, cls) { var b = el('button', 'nc-btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.onclick = fn; return b; }
  function read(r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || 'HTTP ' + r.status); return j; }); }
  /** One at a time, in order, so a save is on the disk before what comes after it. */
  var last = Promise.resolve();
  function send(body) {
    var next = last.then(function () { return fetch('/api/code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }).then(read);
    last = next.catch(function () {});
    return next;
  }
  function dirty() { return open !== null && area.value !== base; }
  function current() { return files.filter(function (f) { return f.name === open; })[0] || null; }

  function take(j) {
    files = j.files; runs = j.run;
    var box = $('files'); box.textContent = '';
    if (!files.length) box.appendChild(el('div', 'nc-dim note', 'No files yet. Make your first one here.'));
    files.forEach(function (f) { var b = button(f.name, function () { show(f.name); }, f.name === open ? 'on' : ''); b.setAttribute('aria-pressed', String(f.name === open)); box.appendChild(b); });
    var gone = $('deleted'); gone.textContent = '';
    if (j.deleted.length) gone.appendChild(el('div', 'nc-dim note', 'Deleted'));
    j.deleted.forEach(function (n) { gone.appendChild(button('Bring back ' + n, function () { send({ action: 'undo', name: n }).then(function (k) { take(k); return show(n); }).then(function () { status(n + ' is back.', 'ok'); }).catch(fail); })); });
    var s = $('switch');
    s.hidden = runs.fixed; s.textContent = runs.on ? 'Running code: on' : 'Running code: off'; s.setAttribute('aria-checked', String(runs.on)); s.classList.toggle('on', runs.on);
    $('switchnote').textContent = (runs.fixed ? 'NEUROCLAW_CODE_RUN has turned running code ' + (runs.on ? 'on. ' : 'off. ') : '') + (runs.on
      ? 'You and the AI can run code. It runs in a sandbox: no internet, none of your other files, 30 seconds.' : runs.fixed ? '' : 'Turn it on to let you and the AI run code, in a sandbox without internet or your other files.');
    buttons();
  }
  function buttons() {
    var f = current();
    $('main').hidden = open === null;
    $('name').textContent = (open || '') + (dirty() ? ' (not saved)' : '');
    $('save').disabled = !dirty();
    $('undo').disabled = !f || !f.undo;
    $('run').hidden = !f || !f.language;
    $('run').disabled = running; $('run').textContent = running ? 'Running...' : 'Run';
    $('inputbox').hidden = !f || !f.language || f.language === 'html';
  }

  // ── the editor ──
  var WORDS = {
    python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield match case',
    javascript: 'async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield interface type enum implements private public protected readonly as declare namespace',
    shell: 'if then else elif fi for while until do done case esac in function return exit export local set unset echo cd read shift trap'
  };
  WORDS.typescript = WORDS.javascript;
  var rules = {}, TICK = String.fromCharCode(96);
  function rule(lang) {
    if (rules[lang]) return rules[lang];
    if (!WORDS[lang]) return null;
    var str = '"(?:\\\\.|[^"\\\\\\n])*"?|\'(?:\\\\.|[^\'\\\\\\n])*\'?', c = lang === 'python' || lang === 'shell' ? '(?<![\\w$])#[^\\n]*' : '//[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$)';
    if (lang === 'python') str = '"""[\\s\\S]*?(?:"""|$)|\'\'\'[\\s\\S]*?(?:\'\'\'|$)|' + str;
    else if (lang !== 'shell') str += '|' + TICK + '(?:\\\\[\\s\\S]|[^' + TICK + '\\\\])*' + TICK + '?';
    return rules[lang] = new RegExp('(' + c + ')|(' + str + ')|\\b(' + WORDS[lang].split(' ').join('|') + ')\\b|\\b(\\d[\\w.]*)', 'g');
  }
  function paint() {
    var text = area.value, box = $('paint'), f = current(), re = f && text.length < 100000 ? rule(f.language) : null, at = 0, m;
    box.textContent = '';
    if (re) {
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        if (m.index > at) box.appendChild(document.createTextNode(text.slice(at, m.index)));
        box.appendChild(el('span', m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : 'n', m[0]));
        at = m.index + m[0].length;
      }
    }
    box.appendChild(document.createTextNode(text.slice(at) + '\n'));
    var n = text.split('\n').length, g = ''; for (var i = 1; i <= n; i++) g += i + '\n';
    $('gutter').textContent = g;
    follow();
  }
  function follow() { $('paint').scrollTop = $('gutter').scrollTop = area.scrollTop; $('paint').scrollLeft = area.scrollLeft; }
  function set(text) { area.value = text; base = area.value; paint(); buttons(); }
  area.addEventListener('scroll', follow);
  area.addEventListener('input', function () { paint(); buttons(); });
  /** Typed through the browser, so Ctrl+Z still works. */
  function type(s) { if (!document.execCommand('insertText', false, s)) { area.setRangeText(s, area.selectionStart, area.selectionEnd, 'end'); area.dispatchEvent(new Event('input')); } }
  var leaving = false;
  area.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey) {
      if (e.key === 'Enter') { e.preventDefault(); run(); } else if (e.key.toLowerCase() === 's') { e.preventDefault(); save().catch(fail); }
      return;
    }
    // Escape, then Tab, leaves the editor: Tab alone would trap somebody who only has a keyboard.
    if (e.key === 'Escape') { leaving = true; return; }
    if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !leaving) { e.preventDefault(); type('    '); }
    if (e.key === 'Enter' && !e.isComposing) {
      var line = area.value.slice(area.value.lastIndexOf('\n', area.selectionStart - 1) + 1, area.selectionStart), pad = /^[ \t]*/.exec(line)[0];
      if (/[:{(\[]\s*$/.test(line)) pad += '    ';
      if (pad) { e.preventDefault(); type('\n' + pad); }
    }
    leaving = false;
  });

  // ── files ──
  function save() {
    if (!dirty()) return Promise.resolve();
    var name = open, text = area.value;
    return send({ action: 'save', name: name, text: text, was: base }).then(function (j) { if (open === name) base = text; take(j); status('Saved ' + name + '.', 'ok'); });
  }
  /** Going to another file saves this one first: nothing typed is lost, and Undo save takes it back. */
  function show(name) {
    return save().then(function () { return fetch('/api/code?name=' + encodeURIComponent(name)); }).then(read).then(function (j) {
      var same = open === name;
      open = name; set(j.text); if (!same) $('result').hidden = true;
      Array.prototype.forEach.call($('files').children, function (b) { b.classList.toggle('on', b.textContent === name); b.setAttribute('aria-pressed', String(b.textContent === name)); });
      status('');
    }).catch(fail);
  }
  function make(name, text) {
    return save().then(function () { return send({ action: 'save', name: name, text: text, was: null }); }).then(function (j) { take(j); return show(j.name); }).then(function () { area.focus(); });
  }
  $('newfile').onsubmit = function (e) { e.preventDefault(); var n = $('newname').value.trim(); make(n && n.indexOf('.') < 0 ? n + '.py' : n, '').then(function () { $('newname').value = ''; }).catch(fail); };
  $('save').onclick = function () { save().catch(fail); };
  $('undo').onclick = function () {
    var name = open; area.value = base;
    send({ action: 'undo', name: name }).then(function (j) {
      take(j);
      if (current()) return show(name).then(function () { status('Took back the last save.', 'ok'); });
      open = null; buttons(); status('Took back making ' + name + '.', 'ok');
    }).catch(fail);
  };
  $('delete').onclick = function () { var name = open; save().then(function () { return send({ action: 'delete', name: name }); }).then(function (j) { open = null; base = ''; take(j); $('result').hidden = true; status('Deleted ' + name + '. You can bring it back on the left.', 'ok'); }).catch(fail); };
  $('copy').onclick = function () { navigator.clipboard.writeText(area.value).then(function () { status('Copied.', 'ok'); }, function () { area.select(); document.execCommand('copy'); status('Copied.', 'ok'); }); };
  $('switch').onclick = function () { send({ action: 'switch', on: !runs.on }).then(function (j) { take(j); status(runs.on ? 'Code can run now.' : 'Code cannot run any more.', 'ok'); }).catch(fail); };
  window.addEventListener('beforeunload', function (e) { if (dirty()) e.preventDefault(); });

  // ── running ──
  function run() {
    var f = current(); if (!f || !f.language || running) return;
    var out = $('out'); out.textContent = ''; $('result').hidden = false; $('how').textContent = '';
    if (f.language === 'html') {
      var frame = el('iframe'); frame.title = f.name; frame.setAttribute('sandbox', 'allow-scripts');
      frame.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP.replace(/'/g, '&#39;')}">' + area.value;
      out.appendChild(frame); return;
    }
    if (!runs.on) {
      out.appendChild(el('div', 'note', 'Running code is switched off.' + (runs.fixed ? ' NEUROCLAW_CODE_RUN decides it.' : '')));
      if (!runs.fixed) out.appendChild(button('Turn it on and run', function () { send({ action: 'switch', on: true }).then(function (j) { take(j); run(); }).catch(fail); }, 'primary'));
      return;
    }
    running = true; buttons();
    var name = open;
    send({ action: 'run', name: name, text: area.value, input: $('input').value }).then(function (j) {
      var r = j.result; if (open !== name) return;
      if (r.stdout) out.appendChild(el('pre', 'out', r.stdout));
      if (r.stderr) out.appendChild(el('pre', 'out bad', r.stderr));
      if (!r.stdout && !r.stderr) out.appendChild(el('div', 'nc-dim note', 'It printed nothing.'));
      Object.keys(r.made).forEach(function (k) {
        var line = el('div', 'line'); line.appendChild(el('b', 'grow', 'It made ' + k));
        if (k.indexOf('/') < 0) line.appendChild(button('Keep it', function () { var b = this; send({ action: 'save', name: k, text: r.made[k] }).then(function (x) { take(x); b.disabled = true; b.textContent = 'Kept'; }).catch(fail); }));
        out.appendChild(line); out.appendChild(el('pre', 'out', r.made[k]));
      });
      $('how').textContent = r.timedOut ? 'Stopped after ' + Math.round(r.ms / 1000) + ' seconds' : (r.ok ? 'Finished' : 'Ended with an error (exit ' + r.code + ')') + ' in ' + (r.ms / 1000).toFixed(1) + ' s';
    }).catch(function (e) { out.appendChild(el('div', 'note bad', e.message)); }).then(function () { running = false; buttons(); });
  }
  $('run').onclick = run;

  fetch('/api/code').then(read).then(function (j) {
    take(j);
    var given = null; try { given = JSON.parse(localStorage.getItem('${HANDOVER}') || 'null'); localStorage.removeItem('${HANDOVER}'); } catch (e) { /* storage blocked */ }
    if (given && given.name) {
      var dot = given.name.lastIndexOf('.'), name = given.name, n = 1;
      while (files.some(function (f) { return f.name === name; })) name = given.name.slice(0, dot) + '-' + (++n) + given.name.slice(dot);
      return make(name, String(given.text || ''));
    }
    if (files.length) return show(files[0].name);
  }).catch(fail);
})();
</script>
</body>
</html>`;

/** The languages the chat's button can run, by the word after the fence, and the ending each gets as a file. */
const BLOCK_ENDINGS = { python: 'py', py: 'py', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', bash: 'sh', sh: 'sh', shell: 'sh', html: 'html' };

/**
 * In the chat: the code blocks of a reply, each with Run and Open on the Code page. The chat page adds a Run code button
 * under a reply that has any (ncCode.blocks), and the button opens ncCode.panel.
 */
export const CODE_BLOCKS_CLIENT_JS = String.raw`
var ncCode = (function () {
  var ENDINGS = ${JSON.stringify(BLOCK_ENDINGS)}, F = String.fromCharCode(96, 96, 96);
  function blocks(text) {
    var re = new RegExp('(?:^|\\n)[ \\t]*' + F + '([A-Za-z0-9]+)[^\\n]*\\n([\\s\\S]*?)\\n[ \\t]*' + F, 'g'), out = [], m;
    while ((m = re.exec(text || ''))) {
      var lang = m[1].toLowerCase();
      if (Object.prototype.hasOwnProperty.call(ENDINGS, lang) && m[2].trim()) out.push({ language: lang, ending: ENDINGS[lang], text: m[2] + '\n' });
    }
    return out;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function button(text, fn) { var b = el('button', 'dots-btn', text); b.type = 'button'; b.onclick = fn; return b; }
  function panel(text) {
    var box = el('div');
    blocks(text).forEach(function (b) {
      var code = el('pre', '', b.text), line = el('div'), out = el('pre'); out.hidden = true; out.setAttribute('aria-live', 'polite');
      code.style.cssText = out.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto;margin:6px 0;';
      function say(t) { out.hidden = false; out.textContent = t; }
      line.appendChild(el('b', '', b.language + ' '));
      if (b.ending !== 'html') line.appendChild(button('Run', function () {
        var me = this; me.disabled = true; say('Running...');
        fetch('/api/code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'run', language: b.language, text: b.text }) })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j.result; }); })
          .then(function (r) {
            var made = Object.keys(r.made);
            say([r.stdout, r.stderr, r.timedOut ? 'Stopped after ' + Math.round(r.ms / 1000) + ' seconds.' : r.ok ? '' : 'Ended with an error (exit ' + r.code + ').', made.length ? 'It made ' + made.join(', ') + '. Open it on the Code page to keep them.' : ''].filter(Boolean).join('\n') || 'It printed nothing.');
          }).catch(function (e) { say(e.message); }).then(function () { me.disabled = false; });
      }));
      line.appendChild(button('Open on the Code page', function () {
        try { localStorage.setItem('${HANDOVER}', JSON.stringify({ name: 'from-chat.' + b.ending, text: b.text })); } catch (e) { say('This window cannot hand the code over. Copy it instead.'); return; }
        location.href = '/code';
      }));
      box.appendChild(line); box.appendChild(code); box.appendChild(out);
    });
    return box;
  }
  return { blocks: blocks, panel: panel };
})();
`;
