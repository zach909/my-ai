/**
 * Plugin "ai-skills-routes": every AI in the repo as a net skill (models && skills/core/ai-skills.ts): the list, the switches, and connecting one
 * to Kimi. The page is /net-skills.
 *
 *   GET  /api/ai-skills                              { model, skills, connecting, last }
 *   POST /api/ai-skills  { name, enabled: boolean }  switch one on or off
 *   POST /api/ai-skills  { name, connect: true }     teach Kimi to use its answers (background; kept only if it helps)
 */
import { aiSkill, listAiSkills, switchAiSkill } from '../../models && skills/core/ai-skills.js';
import type { ConnectResult } from '../../models && skills/core/open-model/ai-connect.js';
import { openBrain } from '../../models && skills/core/open-model/open-brain.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { netSkillIcon } from '../net-skill-icon.js';
import type { ServerPlugin } from '../server-plugins.js';

let connecting: { name: string; line: string } | null = null;
let last: { name: string; text: string } | null = null;

/** What came of it, in one line a person can read. */
export function connectText(title: string, r: ConnectResult): string {
  const right = r.right ? ` On ${r.right.of} questions it never saw, Kimi alone got ${r.right.kimi} right and with ${title} ${r.right.together}.` : '';
  return r.kept ? `${title} is connected to Kimi.${right}` : `Connecting ${title} did not help, so it was not kept.${right}`;
}

function start(name: string, title: string): void {
  connecting = { name, line: 'waiting for its turn' };
  openBrain().connectAi(name, (line) => { if (connecting) connecting.line = line.trim(); })
    .then((r) => { last = { name, text: connectText(title, r) }; }, (err) => { last = { name, text: `${title} was not connected: ${(err as Error).message}` }; })
    .finally(() => { connecting = null; });
}

export const NET_SKILLS_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Net skills</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { position:relative; z-index:2; max-width:760px; margin:0 auto; padding:28px 16px 60px; display:grid; gap:14px; }
  h1 { font-size:22px; margin:6px 8px 0; }
  h2 { font-size:14px; font-weight:600; margin:0 0 12px; color:rgba(240,240,240,.62); }
  .panel { padding:20px 22px; border-radius:32px; }
  .list { display:grid; gap:14px; }
  .row { display:flex; gap:14px; align-items:center; }
  .row > div { flex:1; min-width:0; }
  .nc-net-skill { flex:none; display:block; color:#c8c8c8; }
  .nc-net-skill[data-state=off] { opacity:.5; }
  h1 { display:flex; align-items:center; gap:10px; }
  .name { font-size:15px; }
  .about { font-size:13px; line-height:1.45; }
  button { flex:none; min-width:64px; min-height:44px; }
  button[aria-checked=false] { opacity:.5; }
  #status { font-size:13px; min-height:1.3em; margin:0 8px; }
</style>
</head>
<body class="nc-soft">
<main>
  <h1>${netSkillIcon(34)}Net skills</h1>
  <div class="nc-dim" style="margin:0 8px;font-size:14px">Every AI in NeuroClaw. Switch one off and the app works without it. Connect one and Kimi learns to use its answers, if that makes Kimi's replies better.</div>
  <div id="status" class="nc-dim" role="status"></div>
  <div id="groups" class="list"></div>
</main>
<script>
(function () {
  var groups = document.getElementById('groups'), status = document.getElementById('status'), timer = 0;
  var ICON = { on: '${netSkillIcon(28)}', connected: '${netSkillIcon(28, 'connected')}', off: '${netSkillIcon(28, 'off')}' };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function call(body) {
    return fetch('/api/ai-skills', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; }); });
  }
  function act(body) { call(body).then(show, function (e) { status.textContent = e.message; }); }
  function row(s, d) {
    var r = el('div', 'row'), t = el('div');
    r.innerHTML = ICON[s.state === 'asleep' ? 'off' : s.state] || ICON.on;
    t.appendChild(el('div', 'name', s.title + (s.state === 'connected' ? ' (connected to Kimi)' : '')));
    t.appendChild(el('div', 'about nc-dim', s.about + (s.note && s.state !== 'by hand' ? ' ' + s.note : '')));
    r.appendChild(t);
    if (s.canConnect && s.state !== 'connected' && s.state !== 'off' && d.model === 'ready') {
      var c = el('button', 'nc-btn', 'Connect'); c.disabled = !!d.connecting; c.onclick = function () { act({ name: s.name, connect: true }); }; r.appendChild(c);
    }
    if (s.canSwitch) {
      var on = s.state !== 'off', b = el('button', 'nc-btn' + (on ? ' primary' : ''), on ? 'On' : 'Off');
      b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(on)); b.setAttribute('aria-label', s.title);
      b.onclick = function () { act({ name: s.name, enabled: !on }); }; r.appendChild(b);
    }
    return r;
  }
  function show(d) {
    groups.textContent = '';
    [['In the app', function (s) { return s.canSwitch; }], ['Always on', function (s) { return s.state === 'base' || s.state === 'locked'; }], ['Run from their own command', function (s) { return s.state === 'by hand'; }]].forEach(function (g) {
      var p = el('section', 'nc-glass panel'), l = el('div', 'list');
      p.appendChild(el('h2', '', g[0]));
      d.skills.filter(g[1]).forEach(function (s) { l.appendChild(row(s, d)); });
      p.appendChild(l); groups.appendChild(p);
    });
    status.textContent = d.connecting ? 'Connecting ' + d.connecting.name + ': ' + d.connecting.line : d.last ? d.last.text : '';
    clearTimeout(timer);
    if (d.connecting) timer = setTimeout(function () { call().then(show, function () {}); }, 3000);
  }
  call().then(show, function (e) { status.textContent = e.message; });
})();
</script>
</body>
</html>`;

export const aiSkillsRoutes: ServerPlugin = {
  id: 'ai-skills-routes',
  description: 'Every AI in the repo as a net skill: the page, the list, the switches, and connecting one to Kimi.',
  order: 133,
  routes: [
    {
      match: (pathname, method) => pathname === '/net-skills' && method === 'GET',
      handle: async ({ server, res }) => { server.sendHtml(res, NET_SKILLS_PAGE); return true; },
    },
    {
      match: (pathname) => pathname === '/api/ai-skills',
      handle: async ({ server, req, res, method }) => {
        const answer = (data: unknown, status = 200): true => { server.sendJson(res, data, status); return true; };
        const brain = openBrain();
        const list = () => ({ model: brain.getStatus().state, skills: listAiSkills(brain.connectedAis()), connecting, last });
        if (method === 'GET') return answer(list());
        if (method !== 'POST') return answer({ error: 'GET or POST' }, 405);
        if (!isOwnerOrAdmin()) return answer({ error: 'Only the owner or an admin can change the net skills.' }, 403);
        const body = await server.parseBody(req).catch(() => null) as { name?: unknown; enabled?: unknown; connect?: unknown } | null;
        const skill = typeof body?.name === 'string' ? aiSkill(body.name) : undefined;
        if (!skill) return answer({ error: 'There is no AI by that name.' }, 404);
        if (typeof body!.enabled === 'boolean') {
          const r = switchAiSkill(skill.name, body!.enabled);
          return r.ok ? answer(list()) : answer({ error: r.why }, 409);
        }
        if (body!.connect !== true) return answer({ error: 'Give enabled (true or false) or connect: true.' }, 400);
        if (!skill.lessons) return answer({ error: `${skill.title} has no lessons to teach Kimi from yet.` }, 409);
        if (!brain.ready) return answer({ error: `Kimi is not ready (${brain.getStatus().detail}).` }, 503);
        if (connecting) return answer({ error: `Still working on ${connecting.name}.` }, 409);
        start(skill.name, skill.title);
        return answer(list(), 202);
      },
    },
  ],
  start: () => undefined,
};
