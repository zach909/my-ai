/**
 * The Learn a task page (/learn-task): give the AI a task, read the report on what its research found, and see the
 * skill it installed (models && skills/core/task-skill.ts, /api/task-skills).
 *
 * Reports are shown as text, never as markup: they quote web pages. Nothing is fetched from anywhere but this
 * server, and the look is the shared one (interface/ambient.ts) through its nc-* classes.
 */
export const LEARN_TASK_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Learn a task</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#110c0e; color:#f8ede9; font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { position:relative; z-index:2; max-width:980px; margin:0 auto; padding:28px 16px 60px; display:grid; gap:14px; }
  h1 { font-size:22px; margin:6px 8px 0; }
  .panel { padding:20px 22px; border-radius:32px; }
  form { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
  form .nc-input { flex:1 1 320px; min-width:0; }
  label { font-size:13px; display:inline-flex; flex-wrap:wrap; gap:6px; align-items:center; }
  #reports { display:grid; gap:8px; }
  .row { display:flex; justify-content:space-between; gap:10px; align-items:center; padding:12px 16px; border-radius:24px; cursor:pointer;
         background:rgba(255,240,232,.05); border:1px solid rgba(255,228,218,.14); transition:background .25s ease, transform .25s cubic-bezier(.34,1.56,.64,1); }
  .row:hover { background:rgba(255,240,232,.1); transform:translateY(-1px); }
  .row.sel { border-color:rgba(227,169,157,.5); }
  .tag { font-size:12px; padding:3px 10px; border-radius:999px; border:1px solid rgba(255,228,218,.2); white-space:nowrap; }
  .tag.installed { color:#8fe3a8; border-color:rgba(143,227,168,.45); }
  .tag.not-installed { color:#ff9aa8; border-color:rgba(255,154,168,.45); }
  #report { white-space:pre-wrap; font-size:14px; line-height:1.55; margin:0; font-family:inherit; }
  #status { font-size:13px; min-height:1.2em; margin:0 8px; }
  .bar { display:flex; gap:10px; justify-content:flex-end; margin-top:12px; }
  @media (prefers-reduced-motion: reduce) { .row { transition:none; } }
</style>
</head>
<body class="nc-soft">
<main>
  <h1>Learn a task</h1>
  <div class="nc-dim" style="margin:0 8px;font-size:14px">Give it a task. It researches how the task is done, shows you a report on what held up, and installs a skill so it knows the method next time. Nothing is installed when nothing held up. You can also say "learn how to ..." in chat.</div>
  <section class="nc-glass panel">
    <form id="f">
      <input id="task" class="nc-input" placeholder="e.g. back up my home folder" autocomplete="off" maxlength="200">
      <button class="nc-btn primary" type="submit" id="go">Research it</button>
      <label><input type="checkbox" id="web" checked> search the web (SearXNG)</label>
      <label title="Adds untrained neurons to the mesh. Off by default: not yet shown to make the AI better."><input type="checkbox" id="graft"> also graft a net skill (experimental)</label>
    </form>
    <label style="margin-top:12px" title="Off by default. When on, asking how to do a task it has no skill for makes it research the task first, which takes longer and uses the web."><input type="checkbox" id="auto"> learn on its own: when I ask "how do I …" about a new task, research it and install the skill</label>
  </section>
  <div id="status" class="nc-dim"></div>
  <section class="nc-glass panel" id="view" hidden>
    <pre id="report"></pre>
    <div class="bar"><button class="nc-btn" id="uninstall" hidden>Uninstall this skill</button></div>
  </section>
  <section class="nc-glass panel">
    <div class="nc-dim" style="font-size:13px;margin-bottom:10px">Reports</div>
    <div id="reports"><span class="nc-dim">None yet.</span></div>
  </section>
</main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var current = null;
  function status(t) { $('status').textContent = t || ''; }
  function json(r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || ('HTTP ' + r.status)); return j; }); }
  function show(rep) {
    current = rep;
    $('view').hidden = false;
    $('report').textContent = rep.markdown + (rep.status === 'uninstalled' ? '\n\n(Skill no longer installed: ' + rep.reason + ')' : '');
    $('uninstall').hidden = rep.status !== 'installed';
    Array.prototype.forEach.call(document.querySelectorAll('.row'), function (el) { el.classList.toggle('sel', el.dataset.id === rep.id); });
  }
  function open(id) { fetch('/api/task-skills?id=' + encodeURIComponent(id)).then(json).then(show).catch(function (e) { status(e.message); }); }
  function list() {
    return fetch('/api/task-skills').then(json).then(function (j) {
      var box = $('reports');
      box.textContent = '';
      if (!j.reports.length) { var s = document.createElement('span'); s.className = 'nc-dim'; s.textContent = 'None yet.'; box.appendChild(s); return; }
      j.reports.forEach(function (r) {
        var row = document.createElement('div'); row.className = 'row'; row.dataset.id = r.id;
        var t = document.createElement('span'); t.textContent = r.task + '  ·  ' + new Date(r.createdAt).toLocaleString();
        var tag = document.createElement('span'); tag.className = 'tag ' + r.status; tag.textContent = r.status.replace('-', ' ');
        row.appendChild(t); row.appendChild(tag);
        row.addEventListener('click', function () { open(r.id); });
        box.appendChild(row);
      });
      if (current) Array.prototype.forEach.call(document.querySelectorAll('.row'), function (el) { el.classList.toggle('sel', el.dataset.id === current.id); });
    }).catch(function (e) { status(e.message); });
  }
  $('f').addEventListener('submit', function (e) {
    e.preventDefault();
    var task = $('task').value.trim();
    if (!task) return;
    $('go').disabled = true;
    status('Researching "' + task + '"…');
    fetch('/api/task-skills', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: task, web: $('web').checked, graft: $('graft').checked }) })
      .then(json).then(function (rep) { status(rep.status === 'installed' ? 'Skill installed.' : 'Not installed: ' + rep.reason); show(rep); return list(); })
      .catch(function (err) { status(err.message); })
      .then(function () { $('go').disabled = false; });
  });
  $('uninstall').addEventListener('click', function () {
    if (!current) return;
    fetch('/api/task-skills?id=' + encodeURIComponent(current.id), { method: 'DELETE' }).then(json)
      .then(function (rep) { status('Uninstalled.'); show(rep); return list(); })
      .catch(function (e) { status(e.message); });
  });
  fetch('/api/task-skills/settings').then(json).then(function (j) { $('auto').checked = j.autoLearn === true; }).catch(function () {});
  $('auto').addEventListener('change', function () {
    var want = $('auto').checked;
    fetch('/api/task-skills/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ autoLearn: want }) })
      .then(json).then(function (j) { $('auto').checked = j.autoLearn === true; status(j.autoLearn ? 'It will learn new tasks on its own.' : 'It learns a task only when you ask.'); })
      .catch(function (e) { $('auto').checked = !want; status('Not saved: ' + e.message); });
  });
  var q = new URLSearchParams(location.search).get('id');
  list().then(function () { if (q) open(q); });
})();
</script>
</body>
</html>
`;
