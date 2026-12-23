// The browser tools, as the extension runs them. The AI on the NeuroClaw server picks a tool (browser-bridge.ts lists
// them); background.js checks it against the person's approval mode and sites (safety.js), then runs it here.
//
// Reading and finding happen in the page (page.js, injected on demand). Clicks, typing and keys go through Chrome's
// debugging connection as real input when it can attach (so web apps such as mail, documents and design tools react as
// they do to a person; Chrome shows a bar saying NeuroClaw is controlling the tab while it is on), else as page events.
// Screenshots, the console, the network and the viewport use the same connection.
import { pageAgent } from './page.js';
import { encodeGif } from './gif.js';

const api = globalThis.chrome;
const GROUP_TITLE = 'NeuroClaw';

// ── tabs: the NeuroClaw tab group ──

/** The job's tabs: the one it works in now, the ones it may use, and the ones it opened (only those can be closed). */
export function jobTabs(state, job) {
  const key = job || '_direct';
  state.jobs[key] ??= { current: null, allowed: [], opened: [] };
  return state.jobs[key];
}

export async function groupTab(state, tabId) {
  try {
    const tab = await api.tabs.get(tabId);
    const known = state.groups[tab.windowId];
    if (known !== undefined) {
      try { await api.tabGroups.get(known); await api.tabs.group({ tabIds: [tabId], groupId: known }); return; } catch { /* that group is gone */ }
    }
    const groupId = await api.tabs.group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
    await api.tabGroups.update(groupId, { title: GROUP_TITLE, color: 'grey' });
    state.groups[tab.windowId] = groupId;
  } catch { /* tab groups unavailable (another browser): the tabs still work */ }
}

/** The tab a command acts on: the one it names (if the job may use it), else the job's current tab. */
export async function tabFor(state, job, args) {
  const t = jobTabs(state, job);
  if (args.tab_id !== undefined && args.tab_id !== null && args.tab_id !== '') {
    const id = Number(args.tab_id);
    if (!t.allowed.includes(id) && !(await inGroup(state, id))) throw new Error(`Tab ${id} is not in your NeuroClaw group. Use list_tabs.`);
    return api.tabs.get(id);
  }
  if (t.current !== null) { try { return await api.tabs.get(t.current); } catch { t.current = null; } }
  const [active] = await api.tabs.query({ active: true, lastFocusedWindow: true });
  if (!active) throw new Error('There is no tab to work in.');
  t.current = active.id;
  if (!t.allowed.includes(active.id)) t.allowed.push(active.id);
  return active;
}

async function inGroup(state, tabId) {
  try { const tab = await api.tabs.get(tabId); return Object.values(state.groups).includes(tab.groupId); } catch { return false; }
}

// ── running page.js in a tab ──

export async function inPage(tabId, op, args = {}) {
  let res;
  try {
    [res] = await api.scripting.executeScript({ target: { tabId }, func: pageAgent, args: [op, args] });
  } catch (e) {
    const m = String(e && e.message || e);
    if (/Cannot access|permission|host/i.test(m)) throw Object.assign(new Error('NeuroClaw does not have access to this site yet.'), { needsAccess: true });
    throw new Error(`Could not reach the page: ${m}`);
  }
  const r = res && res.result;
  if (!r) throw new Error('The page did not answer (it may still be loading).');
  return r;
}

const must = (r) => { if (!r.ok) throw new Error(r.text); return r; };

// ── the debugging connection: real input, screenshots, console, network, viewport ──

const attached = new Set();
const logs = new Map(); // tabId -> { console: [], network: Map }

export function onDebuggerEvent(source, method, params) {
  const tabId = source.tabId;
  const L = logs.get(tabId);
  if (!L) return;
  const now = Date.now();
  if (method === 'Runtime.consoleAPICalled') {
    L.console.push({ at: now, level: params.type, text: (params.args || []).map(a => a.value ?? a.description ?? a.type).join(' ').slice(0, 2000), where: params.stackTrace?.callFrames?.[0] ? `${params.stackTrace.callFrames[0].url}:${params.stackTrace.callFrames[0].lineNumber + 1}` : '' });
  } else if (method === 'Runtime.exceptionThrown') {
    const d = params.exceptionDetails || {};
    L.console.push({ at: now, level: 'error', text: `Uncaught ${d.exception?.description || d.text || 'error'}`.slice(0, 2000), where: d.url ? `${d.url}:${(d.lineNumber ?? 0) + 1}` : '' });
  } else if (method === 'Log.entryAdded') {
    const e = params.entry;
    L.console.push({ at: now, level: e.level, text: String(e.text).slice(0, 2000), where: e.url || '' });
  } else if (method === 'Network.requestWillBeSent') {
    L.network.set(params.requestId, { at: now, url: params.request.url, method: params.request.method, type: params.type || '', status: null, ms: null, failed: null, start: params.timestamp });
  } else if (method === 'Network.responseReceived') {
    const r = L.network.get(params.requestId); if (r) { r.status = params.response.status; r.type = params.type || r.type; }
  } else if (method === 'Network.loadingFinished') {
    const r = L.network.get(params.requestId); if (r && r.start) r.ms = Math.round((params.timestamp - r.start) * 1000);
  } else if (method === 'Network.loadingFailed') {
    const r = L.network.get(params.requestId); if (r) { r.failed = params.errorText || 'failed'; if (r.start) r.ms = Math.round((params.timestamp - r.start) * 1000); }
  }
  if (L.console.length > 500) L.console.splice(0, L.console.length - 500);
  if (L.network.size > 800) { const first = L.network.keys().next().value; L.network.delete(first); }
}
export function onDebuggerDetach(source) { attached.delete(source.tabId); logs.delete(source.tabId); }

export async function attach(tabId) {
  if (attached.has(tabId)) return true;
  try { await api.debugger.attach({ tabId }, '1.3'); } catch (e) { if (!/already attached/i.test(String(e?.message))) return false; }
  attached.add(tabId);
  logs.set(tabId, { console: [], network: new Map() });
  try { await cdp(tabId, 'Runtime.enable'); await cdp(tabId, 'Log.enable'); await cdp(tabId, 'Network.enable'); await cdp(tabId, 'Page.enable'); } catch { /* still usable for input */ }
  return true;
}
export async function detachAll() { for (const id of [...attached]) { try { await api.debugger.detach({ tabId: id }); } catch { /* gone */ } attached.delete(id); logs.delete(id); } }
export const cdp = (tabId, method, params = {}) => api.debugger.sendCommand({ tabId }, method, params);

const KEYS = { enter: [13, 'Enter', '\r'], tab: [9, 'Tab'], escape: [27, 'Escape'], esc: [27, 'Escape'], backspace: [8, 'Backspace'], delete: [46, 'Delete'], space: [32, ' ', ' '], arrowup: [38, 'ArrowUp'], arrowdown: [40, 'ArrowDown'], arrowleft: [37, 'ArrowLeft'], arrowright: [39, 'ArrowRight'], up: [38, 'ArrowUp'], down: [40, 'ArrowDown'], left: [37, 'ArrowLeft'], right: [39, 'ArrowRight'], home: [36, 'Home'], end: [35, 'End'], pageup: [33, 'PageUp'], pagedown: [34, 'PageDown'] };

/** "ctrl+shift+a" -> the key events Chrome needs. */
export function parseKeys(combo) {
  const parts = String(combo || '').split('+').map(p => p.trim()).filter(Boolean);
  let mods = 0;
  let key = parts.pop() || '';
  for (const p of parts) { const l = p.toLowerCase(); if (l === 'alt') mods |= 1; else if (l === 'ctrl' || l === 'control') mods |= 2; else if (l === 'meta' || l === 'cmd' || l === 'super') mods |= 4; else if (l === 'shift') mods |= 8; }
  const k = KEYS[key.toLowerCase()];
  if (k) return { mods, key: k[1], code: k[1].length === 1 ? 'Space' : k[1], vk: k[0], text: mods & 6 ? '' : (k[2] || '') };
  if (/^f([1-9]|1[0-2])$/i.test(key)) { const n = Number(key.slice(1)); return { mods, key: key.toUpperCase(), code: key.toUpperCase(), vk: 111 + n, text: '' }; }
  if (key.length === 1) {
    const up = key.toUpperCase();
    const code = /[a-z]/i.test(key) ? `Key${up}` : /\d/.test(key) ? `Digit${key}` : '';
    return { mods, key: mods & 8 ? up : key, code, vk: up.charCodeAt(0), text: mods & 6 ? '' : (mods & 8 ? up : key) };
  }
  throw new Error(`Unknown key "${key}".`);
}

async function realKey(tabId, combo) {
  const k = parseKeys(combo);
  const base = { modifiers: k.mods, key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
  await cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: k.text ? 'keyDown' : 'rawKeyDown', text: k.text || undefined, unmodifiedText: k.text || undefined });
  await cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
}

async function realClick(tabId, x, y) {
  await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

export async function screenshot(tabId, { quality = 70, maxWidth = 0 } = {}) {
  if (!(await attach(tabId))) {
    // No debugging connection (DevTools is open on it, or this browser refuses): the visible tab only.
    const tab = await api.tabs.get(tabId);
    return { base64: (await api.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality })).split(',')[1], via: 'visible' };
  }
  const shot = await cdp(tabId, 'Page.captureScreenshot', { format: 'jpeg', quality, ...(maxWidth ? {} : {}) });
  return { base64: shot.data, via: 'debugger' };
}

async function decode(base64, type = 'image/jpeg') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return createImageBitmap(new Blob([bytes], { type }));
}

function pixels(bitmap, w, h) {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d');
  g.drawImage(bitmap, 0, 0, w, h);
  return { canvas: c, ctx: g, data: g.getImageData(0, 0, w, h).data };
}

async function toBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}

// ── recording a GIF ──

export const recorder = { on: false, frames: [], width: 0, height: 0 };
const GIF_WIDTH = 640, MAX_FRAMES = 120;

export async function addFrame(tabId) {
  if (!recorder.on || recorder.frames.length >= MAX_FRAMES) return;
  try {
    const shot = await screenshot(tabId, { quality: 60 });
    const bmp = await decode(shot.base64);
    if (!recorder.width) { recorder.width = Math.min(GIF_WIDTH, bmp.width); recorder.height = Math.round(bmp.height * recorder.width / bmp.width); }
    recorder.frames.push({ rgba: pixels(bmp, recorder.width, recorder.height).data, delayMs: 900 });
  } catch { /* a frame that cannot be taken is skipped */ }
}

// ── the tools ──

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function waitLoaded(tabId, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const t = await api.tabs.get(tabId); if (t.status === 'complete') return; } catch { return; }
    await sleep(200);
  }
}

/** Fetch a picture or file by address (for upload_file url and compare_design url). Public http(s) only. */
async function fetchFile(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http and https addresses can be fetched.');
  const r = await fetch(u.href, { credentials: 'omit' });
  if (!r.ok) throw new Error(`Could not get ${u.href}: ${r.status}`);
  const blob = await r.blob();
  if (blob.size > 15 * 1024 * 1024) throw new Error('That file is larger than 15 MB.');
  return { name: decodeURIComponent(u.pathname.split('/').pop() || 'file'), type: blob.type || 'application/octet-stream', base64: await toBase64(blob) };
}

const PRESETS = { phone: [390, 844, true], tablet: [820, 1180, true], laptop: [1366, 768, false], desktop: [1920, 1080, false] };

/**
 * Run one tool. Returns { ok, text, data? }. `state` holds the job's tabs and groups (background.js keeps it),
 * `job` is the job id or null, `ui` lets a tool show things in the side panel (screenshots, pictures) and pause for
 * the person (wait_for_person).
 */
export async function runTool(state, job, tool, args, ui) {
  const t = jobTabs(state, job);
  switch (tool) {
    case 'list_tabs': {
      const groupIds = new Set(Object.values(state.groups));
      const tabs = (await api.tabs.query({})).filter(x => groupIds.has(x.groupId) || t.allowed.includes(x.id));
      if (!tabs.length) return { ok: true, text: 'No tabs yet: the job will use the tab you are on.' };
      return { ok: true, text: tabs.map(x => `${x.id === t.current ? '* ' : '  '}tab ${x.id}: ${x.title || '(loading)'} - ${x.url || x.pendingUrl || ''}`).join('\n') };
    }
    case 'open_tab': {
      const tab = await api.tabs.create({ url: String(args.url), active: false });
      t.allowed.push(tab.id); t.opened.push(tab.id); t.current = tab.id;
      await groupTab(state, tab.id);
      await waitLoaded(tab.id);
      return { ok: true, text: `Opened tab ${tab.id} at ${args.url} in your NeuroClaw group (in the background). It is now the tab you work in.` };
    }
    case 'switch_tab': { const tab = await tabFor(state, job, args); t.current = tab.id; return { ok: true, text: `Now working in tab ${tab.id}: ${tab.title}` }; }
    case 'close_tab': {
      const id = Number(args.tab_id);
      if (!t.opened.includes(id)) return { ok: false, text: 'Only tabs this job opened can be closed.' };
      await api.tabs.remove(id);
      t.opened = t.opened.filter(x => x !== id); t.allowed = t.allowed.filter(x => x !== id);
      if (t.current === id) t.current = t.allowed[t.allowed.length - 1] ?? null;
      return { ok: true, text: `Closed tab ${id}.` };
    }
    case 'record_gif': {
      if (args.action === 'start') {
        Object.assign(recorder, { on: true, frames: [], width: 0, height: 0 });
        try { const tab = await tabFor(state, job, args); await addFrame(tab.id); } catch { /* first frame comes with the first step */ }
        return { ok: true, text: 'Recording. Every step adds a frame; call record_gif with action "stop" and a name when done.' };
      }
      if (!recorder.on) return { ok: false, text: 'Nothing is being recorded. Start with action "start".' };
      try { const tab = await tabFor(state, job, args); await addFrame(tab.id); } catch { /* fine */ }
      recorder.on = false;
      if (!recorder.frames.length) return { ok: false, text: 'No frames were captured.' };
      const gif = encodeGif(recorder.frames, recorder.width, recorder.height);
      const blob = new Blob([gif], { type: 'image/gif' });
      const base64 = await toBase64(blob);
      const name = String(args.name || `recording-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`);
      ui.show({ kind: 'gif', name, dataUrl: `data:image/gif;base64,${base64}` });
      const n = recorder.frames.length;
      recorder.frames = [];
      return { ok: true, text: `Recorded ${n} frames (${recorder.width} x ${recorder.height}, ${Math.round(gif.length / 1024)} KB).`, data: { gif: base64, name } };
    }
  }

  const tab = await tabFor(state, job, args);
  const id = tab.id;
  const out = await (async () => {
    switch (tool) {
      case 'read_page': return must(await inPage(id, 'read', { filter: args.filter }));
      case 'page_text': return must(await inPage(id, 'text'));
      case 'find': return must(await inPage(id, 'find', { query: args.query }));
      case 'extract_table': {
        let r = must(await inPage(id, 'tables', { index: args.index }));
        if (r.data?.rows) ui.show({ kind: 'table', rows: r.data.rows.slice(0, 2000) });
        return { ok: true, text: r.text };
      }
      case 'extract_links': { const r = must(await inPage(id, 'links', { match: args.match })); return { ok: true, text: r.text }; }
      case 'inspect_dom': return must(await inPage(id, 'inspect', { selector: args.selector, ref: args.ref }));
      case 'click': {
        if (args.ref) {
          const p = must(await inPage(id, 'point', { ref: args.ref })).data;
          if (await attach(id)) { await realClick(id, p.x, p.y); await sleep(300); const d = await inPage(id, 'describe', { ref: args.ref }).catch(() => null); return { ok: true, text: `Clicked ${d?.ok ? `${d.data.role} "${d.data.name}"` : args.ref}.` }; }
          return must(await inPage(id, 'click', { ref: args.ref }));
        }
        if (args.x === undefined || args.y === undefined) return { ok: false, text: 'Give a ref, or x and y.' };
        if (await attach(id)) { await realClick(id, Number(args.x), Number(args.y)); return { ok: true, text: `Clicked at ${args.x},${args.y}.` }; }
        return must(await inPage(id, 'click', { x: args.x, y: args.y }));
      }
      case 'type': {
        const text = String(args.text ?? '');
        must(await inPage(id, 'focus', { ref: args.ref, clear: !!args.clear }));
        if (await attach(id)) {
          await cdp(id, 'Input.insertText', { text });
          if (args.submit) await realKey(id, 'Enter');
          return { ok: true, text: `Typed ${text.length} characters${args.submit ? ' and pressed Enter' : ''}.` };
        }
        return must(await inPage(id, 'type', { ref: args.ref, text, submit: !!args.submit }));
      }
      case 'press_key': {
        if (await attach(id)) { for (const combo of String(args.keys).split(/\s+/).filter(Boolean)) await realKey(id, combo); return { ok: true, text: `Pressed ${args.keys}.` }; }
        return must(await inPage(id, 'key', { keys: args.keys }));
      }
      case 'scroll': return must(await inPage(id, 'scroll', { direction: args.direction, ref: args.ref }));
      case 'select_option': return must(await inPage(id, 'select', { ref: args.ref, value: args.value }));
      case 'fill_form': return must(await inPage(id, 'fill', { fields: args.fields }));
      case 'upload_file': {
        const file = args.file || (args.url ? await fetchFile(String(args.url)) : null);
        if (!file) return { ok: false, text: 'Give a path (a file in the workspace) or a url.' };
        return must(await inPage(id, 'upload', { ref: args.ref, files: [file] }));
      }
      case 'navigate': {
        const u = String(args.url);
        if (u === 'back') await api.tabs.goBack(id); else if (u === 'forward') await api.tabs.goForward(id); else if (u === 'reload') await api.tabs.reload(id);
        else await api.tabs.update(id, { url: u });
        await sleep(300);
        await waitLoaded(id);
        const now = await api.tabs.get(id);
        return { ok: true, text: `Now at ${now.url} (${now.title || 'loading'}). Call read_page to see it.` };
      }
      case 'wait': {
        if (args.for_text) {
          const end = Date.now() + Math.min(30, Number(args.seconds) || 15) * 1000;
          while (Date.now() < end) { const r = await inPage(id, 'waitText', { text: args.for_text }).catch(() => null); if (r?.data?.found) return { ok: true, text: `"${args.for_text}" is on the page.` }; await sleep(500); }
          return { ok: false, text: `"${args.for_text}" did not show up.` };
        }
        await sleep(Math.min(30, Math.max(0.2, Number(args.seconds) || 1)) * 1000);
        return { ok: true, text: 'Waited.' };
      }
      case 'wait_for_person': {
        const answer = await ui.waitForPerson(String(args.reason || 'Please do this step yourself.'), id);
        return answer ? { ok: true, text: 'The person is done. Read the page again before going on.' } : { ok: false, text: 'The person did not continue (stopped, or no answer in 10 minutes).' };
      }
      case 'screenshot': {
        const s = await screenshot(id);
        const bmp = await decode(s.base64);
        ui.show({ kind: 'image', title: `Screenshot of ${tab.title || tab.url}`, dataUrl: `data:image/jpeg;base64,${s.base64}` });
        return { ok: true, text: `Screenshot taken (${bmp.width} x ${bmp.height}); the person sees it in the side panel.` };
      }
      case 'console_logs': case 'network_requests': {
        const fresh = !attached.has(id);
        if (!(await attach(id))) return { ok: false, text: 'Chrome would not let NeuroClaw listen to this tab (DevTools may be open on it).' };
        if (args.reload) { await api.tabs.reload(id); await sleep(500); await waitLoaded(id); await sleep(800); }
        const L = logs.get(id);
        const pat = args.pattern ? String(args.pattern).toLowerCase() : '';
        if (tool === 'console_logs') {
          const list = L.console.filter(m => (!args.errors_only || /error|warn/i.test(m.level)) && (!pat || m.text.toLowerCase().includes(pat)));
          const note = fresh && !args.reload ? '\n(Listening started just now. Pass reload true to catch messages from page load.)' : '';
          return { ok: true, text: (list.length ? list.slice(-150).map(m => `[${m.level}] ${m.text}${m.where ? `  (${m.where})` : ''}`).join('\n') : 'No console messages.') + note };
        }
        const list = [...L.network.values()].filter(r => (!args.failed_only || r.failed || (r.status && r.status >= 400)) && (!pat || r.url.toLowerCase().includes(pat)));
        const note = fresh && !args.reload ? '\n(Listening started just now. Pass reload true to see the page load.)' : '';
        return { ok: true, text: (list.length ? list.slice(-150).map(r => `${r.method} ${r.status ?? (r.failed ? 'FAILED' : '...')} ${r.type} ${r.ms ?? '?'} ms  ${r.url.slice(0, 200)}${r.failed ? `  (${r.failed})` : ''}`).join('\n') : 'No requests.') + note };
      }
      case 'set_viewport': {
        if (!(await attach(id))) return { ok: false, text: 'Chrome would not let NeuroClaw change this tab\'s size.' };
        if (args.preset === 'reset') { await cdp(id, 'Emulation.clearDeviceMetricsOverride'); return { ok: true, text: 'The page is back at the window\'s own size.' }; }
        const [w, h, mobile] = args.preset && PRESETS[args.preset] ? PRESETS[args.preset] : [Number(args.width), Number(args.height), Number(args.width) < 600];
        if (!(w >= 200 && w <= 4000 && h >= 200 && h <= 4000)) return { ok: false, text: 'Give a width and height between 200 and 4000, or a preset.' };
        await cdp(id, 'Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
        return { ok: true, text: `The page now renders at ${w} x ${h}${mobile ? ' as a phone or tablet' : ''}.` };
      }
      case 'compare_design': {
        const mock = args.mock || (args.url ? await fetchFile(String(args.url)) : null);
        if (!mock) return { ok: false, text: 'Give the mock picture: a path in the workspace, or a url.' };
        if (!(await attach(id))) return { ok: false, text: 'Chrome would not let NeuroClaw render this tab at the mock\'s size.' };
        const m = await decode(mock.base64, mock.type);
        const w = Math.min(m.width, 4000), h = Math.min(m.height, 4000);
        await cdp(id, 'Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
        await sleep(700);
        const shot = await cdp(id, 'Page.captureScreenshot', { format: 'png' });
        await cdp(id, 'Emulation.clearDeviceMetricsOverride');
        const live = await decode(shot.data, 'image/png');
        const a = pixels(m, w, h).data, b = pixels(live, w, h);
        const diff = b.ctx.createImageData(w, h);
        const G = 8, cells = new Float64Array(G * G);
        let bad = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4;
          const d = Math.abs(a[o] - b.data[o]) + Math.abs(a[o + 1] - b.data[o + 1]) + Math.abs(a[o + 2] - b.data[o + 2]);
          const off = d > 60;
          if (off) { bad++; cells[Math.min(G - 1, Math.floor(y * G / h)) * G + Math.min(G - 1, Math.floor(x * G / w))]++; }
          const grey = (b.data[o] + b.data[o + 1] + b.data[o + 2]) / 3 * 0.35;
          diff.data[o] = off ? 255 : grey; diff.data[o + 1] = off ? 154 : grey; diff.data[o + 2] = off ? 168 : grey; diff.data[o + 3] = 255;
        }
        b.ctx.putImageData(diff, 0, 0);
        const png = await toBase64(await b.canvas.convertToBlob({ type: 'image/png' }));
        ui.show({ kind: 'image', title: 'Design check: pink is where the page differs from the mock', dataUrl: `data:image/png;base64,${png}` });
        const per = (w * h) / (G * G);
        const rows = ['top', 'upper', 'upper middle', 'middle', 'middle', 'lower middle', 'lower', 'bottom'];
        const cols = ['far left', 'left', 'left of centre', 'centre', 'centre', 'right of centre', 'right', 'far right'];
        const worst = [...cells].map((n, i) => ({ i, share: n / per })).filter(c => c.share > 0.05).sort((p, q) => q.share - p.share).slice(0, 5)
          .map(c => `${rows[Math.floor(c.i / G)]} ${cols[c.i % G]}: ${Math.round(c.share * 100)}% differs`);
        const pct = (bad / (w * h)) * 100;
        return { ok: true, text: `Compared at ${w} x ${h}: ${pct.toFixed(1)}% of the page differs from the mock${pct < 1 ? ' (a close match)' : ''}.${worst.length ? `\nMost different areas:\n${worst.join('\n')}` : ''}`, data: { png } };
      }
      default: return { ok: false, text: `The extension does not know the tool "${tool}". Update it.` };
    }
  })();
  if (recorder.on && !/^(read_page|page_text|find|extract_|inspect_dom|console_logs|network_requests|list_tabs)/.test(tool)) await addFrame(id);
  return out;
}

/** After an action: is the tab now on a sign-in page or a CAPTCHA? */
export async function gateCheck(tabId) {
  try { const r = await inPage(tabId, 'gate'); return r.ok && r.data?.kind ? r.data : null; } catch { return null; }
}
