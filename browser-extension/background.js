// The extension's service worker: the side panel opens from the toolbar icon, and this is where the browser work of
// NeuroClaw's AI is carried out.
//
//   the AI (on your NeuroClaw server) --- bridge (long poll) ---> handle(): check, ask the person if needed, run, answer
//
// Every command passes the person's approval mode and site list (safety.js) before it runs. When the AI needs the
// person (an approval, a sign-in page, a CAPTCHA), the side panel shows a card and a notification is sent if the
// panel is not in front. Scheduled tasks (chrome.alarms) and recorded shortcuts run from here too.
//
// It never opens a browser: it runs inside the browser the person already has open, and only acts for a job.
import { DEFAULT_SERVER } from './connection.js'
import { decide, hostOf, isBrowserPage, sitePolicy, summarize } from './safety.js'
import { nextRun, describeSchedule } from './schedule.js'
import { addFrame, attach, detachAll, gateCheck, groupTab, inPage, jobTabs, onDebuggerDetach, onDebuggerEvent, recorder, runTool, tabFor } from './tools.js'

const api = globalThis.chrome
const VERSION = api.runtime.getManifest().version

// ── settings ──

const DEFAULTS = { server: DEFAULT_SERVER, mode: 'ask', speed: 'normal', sites: {}, visited: [], bridge: true, notify: true }
async function settings() {
  const s = await api.storage.local.get(Object.keys(DEFAULTS))
  return { ...DEFAULTS, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== '')) }
}
async function serverUrl() { return (await settings()).server || DEFAULT_SERVER }

async function clientId() {
  let { clientId: id } = await api.storage.local.get('clientId')
  if (!id) { id = crypto.randomUUID(); await api.storage.local.set({ clientId: id }) }
  return id
}

async function post(path, body, signal) {
  const res = await fetch(`${await serverUrl()}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal, credentials: 'include', cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || `The server answered ${res.status}`), { status: res.status })
  return data
}

// ── state shared with the side panel (storage.session survives the worker going to sleep) ──

const state = { jobs: {}, groups: {} }
const ui = { approvals: [], waits: [], recording: null, connected: false, lastError: '' }
const waiting = new Map() // id -> resolve
async function saveUi() { await api.storage.session.set({ ui: { ...ui } }) }
async function saveState() { await api.storage.session.set({ tabsState: state }) }
async function loadState() {
  const { tabsState, ui: saved } = await api.storage.session.get(['tabsState', 'ui'])
  if (tabsState) Object.assign(state, tabsState)
  if (saved) { ui.recording = saved.recording ?? null }
  // Cards from before the worker slept have nobody waiting on them any more.
  ui.approvals = []; ui.waits = []
  await saveUi()
}

function show(item) { api.runtime.sendMessage({ type: 'show', item: { ...item, at: Date.now() } }).catch(() => { /* panel closed */ }) }

async function logActivity(entry) {
  const { activity = [] } = await api.storage.local.get('activity')
  activity.push({ at: Date.now(), ...entry })
  await api.storage.local.set({ activity: activity.slice(-300) })
}

async function panelOpen() {
  try { return (await api.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length > 0 } catch { return false }
}

async function notify(title, message) {
  if (!(await settings()).notify) return
  if (await panelOpen() && ui.approvals.length + ui.waits.length === 0) return
  try { await api.notifications.create(`nc-${Date.now()}`, { type: 'basic', iconUrl: 'icons/icon-128.png', title, message: message.slice(0, 250), priority: 2 }) } catch { /* notifications off */ }
}

/** Put a card in the side panel and wait for the person's answer (or no, after `ms`). */
function ask(kind, card, ms = 5 * 60_000) {
  const id = crypto.randomUUID()
  const list = kind === 'wait' ? ui.waits : ui.approvals
  list.push({ id, kind, ...card, at: Date.now() })
  void saveUi()
  void notify(kind === 'wait' ? 'NeuroClaw needs you' : 'NeuroClaw asks first', card.summary || card.reason || '')
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish('no'), ms)
    function finish(answer) {
      clearTimeout(timer)
      waiting.delete(id)
      const i = list.findIndex(x => x.id === id); if (i >= 0) list.splice(i, 1)
      void saveUi()
      resolve(answer)
    }
    waiting.set(id, finish)
  })
}

// ── one command from the AI ──

const ACTION_TOOLS = new Set(['click', 'type', 'press_key', 'select_option', 'fill_form', 'upload_file', 'navigate', 'scroll'])
const stoppedJobs = new Set()

async function hasAccess(url) {
  const host = hostOf(url)
  if (!host) return true
  try { return await api.permissions.contains({ origins: [`${new URL(url).origin}/*`] }) } catch { return false }
}

/** Make sure the extension may work on a site, asking the person in the side panel when it may not yet. */
async function ensureAccess(url, job) {
  if (!hostOf(url) || await hasAccess(url)) return true
  const origin = new URL(url).origin
  const answer = await ask('access', { job, origin, summary: `Let NeuroClaw read and work on ${new URL(url).hostname}?` })
  return answer !== 'no' && await hasAccess(url)
}

export async function handle(cmd, opts = {}) {
  const { tool, args = {}, job = null } = cmd
  if (job && stoppedJobs.has(job)) return { ok: false, text: 'Stopped.' }
  const s = await settings()
  const t = jobTabs(state, job)
  // The tab the command acts on, and the address it acts on (or goes to).
  let tab = null
  if (!['list_tabs', 'record_gif', 'open_tab'].includes(tool)) {
    try { tab = await tabFor(state, job, args) } catch (e) { return { ok: false, text: e.message } }
  }
  if (tab && job && t.allowed.length === 1 && t.allowed[0] === tab.id) await groupTab(state, tab.id)
  const url = tab ? (tab.url || tab.pendingUrl || '') : ''
  const goingTo = tool === 'navigate' || tool === 'open_tab' ? (/^(back|forward|reload)$/.test(String(args.url)) ? url : String(args.url || '')) : url
  // What the element is, for the checks (page.js describe).
  let info = null
  if (tab && args.ref && ['click', 'type', 'select_option', 'upload_file'].includes(tool)) {
    if (!(await ensureAccess(url, job))) return { ok: false, text: `The person has not given NeuroClaw access to ${hostOf(url)}.` }
    try { const r = await inPage(tab.id, 'describe', { ref: args.ref }); if (!r.ok) return { ok: false, text: r.text }; info = r.data } catch (e) { return { ok: false, text: e.message } }
  } else if (tab && tool === 'press_key') {
    try { const r = await inPage(tab.id, 'focused'); info = r.ok ? r.data : null } catch { /* no access yet: asked below */ }
  } else if (tool === 'close_tab') {
    info = { ownTab: t.opened.includes(Number(args.tab_id)) }
  }
  const d = decide({ tool, args, mode: opts.mode ?? s.mode, sites: s.sites, url: goingTo, info, visited: s.visited })
  if (d.decision === 'deny') { await logActivity({ job, tool, url: goingTo, result: 'refused', why: d.why }); return { ok: false, text: `Not done: ${d.why}` } }
  if (d.decision === 'ask' && !opts.preapproved) {
    const answer = await ask('approve', { job, tool, summary: summarize(tool, args, info, goingTo), why: d.why, risk: d.risk || '', host: hostOf(goingTo) || '' })
    if (answer === 'no') { await logActivity({ job, tool, url: goingTo, result: 'declined' }); return { ok: false, text: 'The person said no to this step. Do not try it again another way; ask them or finish.' } }
    if (answer === 'site' && hostOf(goingTo)) { const sites = { ...s.sites, [hostOf(goingTo)]: 'allow' }; await api.storage.local.set({ sites }) }
  }
  // Access to the site (navigating needs none; reading what is there afterwards does).
  if (tab && tool !== 'navigate' && tool !== 'wait' && tool !== 'screenshot' && tool !== 'switch_tab' && tool !== 'close_tab' && !(await ensureAccess(url, job))) return { ok: false, text: `The person has not given NeuroClaw access to ${hostOf(url)}.` }
  if ((tool === 'navigate' || tool === 'open_tab') && hostOf(goingTo) && !s.visited.includes(hostOf(goingTo))) await api.storage.local.set({ visited: [...s.visited, hostOf(goingTo)].slice(-500) })
  // A sign-in form or CAPTCHA that was already on the page before a click is not news; one that appears after is.
  const pageChanging = tool === 'click' || tool === 'press_key' || (tool === 'type' && args.submit)
  const before = pageChanging && tab ? await gateCheck(tab.id) : null
  let out
  try {
    out = await runTool(state, job, tool, args, { show, waitForPerson: (reason, tabId) => waitForPerson(reason, tabId, job) })
  } catch (e) {
    if (e.needsAccess) { const ok = await ensureAccess(url, job); out = ok ? await runTool(state, job, tool, args, { show, waitForPerson: (reason, tabId) => waitForPerson(reason, tabId, job) }).catch(err => ({ ok: false, text: err.message })) : { ok: false, text: 'No access to this site.' } }
    else out = { ok: false, text: e.message }
  }
  await saveState()
  if (ACTION_TOOLS.has(tool) || tool === 'open_tab') await logActivity({ job, tool, url: goingTo, result: out.ok ? 'done' : 'failed', summary: summarize(tool, args, info, goingTo) })
  // Sign-in pages and CAPTCHAs: the job pauses for the person.
  // Checked after the page may have changed, once per address per job (after the person continues it is not asked again).
  if (out.ok && (tool === 'navigate' || tool === 'open_tab' || tool === 'click' || tool === 'press_key' || (tool === 'type' && args.submit))) {
    const tj = jobTabs(state, job)
    const cur = tj.current
    const curUrl = cur !== null ? (await api.tabs.get(cur).catch(() => ({})))?.url : ''
    tj.gated ??= []
    if (cur !== null && hostOf(curUrl) && !tj.gated.includes(curUrl) && !(before && curUrl === url)) {
      const g = await gateCheck(cur)
      if (g) tj.gated.push(curUrl)
      if (g) {
        const done = await waitForPerson(`${g.why} Please ${g.kind === 'captcha' ? 'complete the check' : 'sign in'} in the tab, then press Continue.`, cur, job)
        out = { ...out, text: `${out.text}\n${done ? `The person finished the ${g.kind === 'captcha' ? 'check' : 'sign-in'}. Read the page again.` : `The page needs the person (${g.kind}), and they did not continue.`}` }
      }
    }
  }
  return out
}

async function waitForPerson(reason, tabId, job) {
  try { const tab = await api.tabs.get(tabId); await api.tabs.update(tabId, { active: true }); await api.windows.update(tab.windowId, { focused: true }) } catch { /* the tab is gone */ }
  return (await ask('wait', { job, reason, tabId }, 10 * 60_000)) !== 'no'
}

// ── the bridge: ask the server for work, do it, answer ──

let looping = false
let controller = null
async function bridgeLoop() {
  if (looping) return
  looping = true
  const id = await clientId()
  let backoff = 1000
  try {
    while ((await settings()).bridge) {
      controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 30_000)
      try {
        const { commands = [] } = await post('/api/browser/bridge/poll', { client: id, version: VERSION, browser: navigator.userAgent.slice(0, 60), wait_ms: 20_000 }, controller.signal)
        if (!ui.connected || ui.lastError) { ui.connected = true; ui.lastError = ''; void saveUi() }
        backoff = 1000
        for (const cmd of commands) {
          void handle(cmd).then(r => post('/api/browser/bridge/result', { id: cmd.id, ok: r.ok, text: r.text, data: r.data })).catch(e => post('/api/browser/bridge/result', { id: cmd.id, ok: false, text: String(e.message || e) }).catch(() => {}))
        }
      } catch (e) {
        if (ui.connected || ui.lastError !== String(e.message)) { ui.connected = false; ui.lastError = e.name === 'AbortError' ? '' : String(e.message || e); void saveUi() }
        await new Promise(r => setTimeout(r, backoff))
        backoff = Math.min(backoff * 2, 30_000)
      } finally { clearTimeout(timer) }
    }
  } finally { looping = false; ui.connected = false; void saveUi() }
}

// Chrome puts an idle service worker to sleep after 30 s; an extension call every 20 s keeps the bridge awake while it
// is switched on (Settings > "Let tools on this computer use the browser"), and the alarm wakes it again if it slept.
setInterval(() => { api.runtime.getPlatformInfo().catch(() => {}) }, 20_000)

// ── jobs started from the side panel, a shortcut or a schedule ──

async function startJob({ prompt, speed, source = 'panel', tabId = null }) {
  const s = await settings()
  let tab = null
  if (tabId !== null) tab = await api.tabs.get(tabId).catch(() => null)
  if (!tab) [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true })
  const job = await post('/api/browser/run', { prompt, speed: speed || s.speed, tab_id: tab?.id ?? null, source })
  const t = jobTabs(state, job.id)
  if (tab && !isBrowserPage(tab.url || '')) { t.current = tab.id; t.allowed = [tab.id] }
  await saveState()
  void bridgeLoop()
  return job
}

async function stopJob(id) {
  stoppedJobs.add(id)
  for (const list of [ui.approvals, ui.waits]) for (const c of [...list]) if (c.job === id) waiting.get(c.id)?.('no')
  try { await post(`/api/browser/jobs/${id}/stop`, {}) } catch { /* it may have finished */ }
  return true
}

// ── recording the person's own steps, and playing them back (shortcuts) ──

async function recordStart() {
  const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true })
  if (!tab || isBrowserPage(tab.url || '')) throw new Error('Open the web page you want to start from, then press Record.')
  if (!(await hasAccess(tab.url))) throw Object.assign(new Error(`Allow NeuroClaw on ${hostOf(tab.url)} first.`), { origin: new URL(tab.url).origin })
  ui.recording = { tabId: tab.id, startUrl: tab.url, steps: [] }
  await inPage(tab.id, 'record', { on: true })
  await saveUi()
  return ui.recording
}

async function recordStop() {
  const rec = ui.recording
  if (!rec) return null
  try { await inPage(rec.tabId, 'record', { on: false }) } catch { /* tab closed */ }
  ui.recording = null
  await saveUi()
  return rec
}

/** Play recorded steps back. Each step passes the same checks as the AI's steps. */
async function replay(shortcut, { mode, tabId = null } = {}) {
  const job = `replay-${crypto.randomUUID().slice(0, 8)}`
  const t = jobTabs(state, job)
  let tab = tabId !== null ? await api.tabs.get(tabId).catch(() => null) : null
  if (!tab) { tab = await api.tabs.create({ url: shortcut.startUrl, active: false }); t.opened.push(tab.id) }
  t.current = tab.id; t.allowed = [tab.id]
  await groupTab(state, tab.id)
  const log = []
  const run = (tool, args) => handle({ tool, args, job }, { mode })
  if (tabId === null) await run('wait', { seconds: 1.5 })
  else await run('navigate', { url: shortcut.startUrl })
  for (const step of shortcut.steps) {
    if (stoppedJobs.has(job)) break
    let r
    if (step.kind === 'navigate') r = await run('navigate', { url: step.url })
    else if (step.kind === 'wait') r = await run('wait_for_person', { reason: step.reason })
    else {
      let ref = null
      for (let i = 0; i < 10 && !ref; i++) {
        const loc = await inPage(tab.id, 'locate', { selector: step.selector, text: step.text }).catch(() => null)
        if (loc?.ok) ref = loc.data.ref; else await new Promise(res => setTimeout(res, 500))
      }
      if (!ref) { log.push(`Stopped: could not find "${step.text || step.selector}".`); break }
      if (step.kind === 'click') r = await run('click', { ref })
      else if (step.kind === 'type') r = await run('type', { ref, text: step.value, clear: true })
      else if (step.kind === 'select') r = await run('select_option', { ref, value: step.value })
      else if (step.kind === 'key') r = await run('press_key', { keys: step.keys })
    }
    log.push(`${r?.ok ? 'done' : 'failed'}: ${step.kind} ${step.text || step.url || step.keys || ''}`.trim())
    if (!r?.ok) { log.push(r?.text || ''); break }
    await new Promise(res => setTimeout(res, 600))
  }
  delete state.jobs[job]
  return { ok: !log.some(l => /^(failed|Stopped)/.test(l)), log }
}

// ── schedules ──

async function reschedule() {
  const { schedules = [] } = await api.storage.local.get('schedules')
  for (const a of await api.alarms.getAll()) if (a.name.startsWith('sched:')) await api.alarms.clear(a.name)
  for (const sc of schedules) {
    if (sc.paused) continue
    const when = nextRun(sc.when)
    if (when) await api.alarms.create(`sched:${sc.id}`, { when })
  }
}

async function runSchedule(id) {
  const { schedules = [], shortcuts = [] } = await api.storage.local.get(['schedules', 'shortcuts'])
  const sc = schedules.find(x => x.id === id)
  if (!sc) return
  const sh = sc.shortcut ? shortcuts.find(x => x.name === sc.shortcut) : null
  let result
  try {
    if (sh?.steps?.length) {
      const r = await replay(sh, {})
      result = r.ok ? `Done: ${r.log.length} steps.` : `Stopped: ${r.log.slice(-2).join(' ')}`
    } else {
      const prompt = [sh?.prompt, sc.prompt].filter(Boolean).join('\n')
      const startUrl = sc.startUrl || sh?.startUrl
      let tabId = null
      if (startUrl) { const tab = await api.tabs.create({ url: startUrl, active: false }); tabId = tab.id; await groupTab(state, tab.id) }
      const job = await startJob({ prompt, source: 'schedule', tabId })
      if (tabId !== null) jobTabs(state, job.id).opened.push(tabId)
      result = `Started job ${job.id}.`
    }
  } catch (e) { result = `Could not run: ${e.message}` }
  sc.lastRun = Date.now(); sc.lastResult = result
  if (sc.when.every === 'once') sc.paused = true
  await api.storage.local.set({ schedules })
  await notify(`Scheduled task: ${sc.name}`, `${describeSchedule(sc.when)}. ${result}`)
  await reschedule()
}

api.alarms.onAlarm.addListener((a) => {
  if (a.name.startsWith('sched:')) void runSchedule(a.name.slice(6))
  if (a.name === 'nc-wake') void bridgeLoop()
})

// ── the side panel's requests ──

api.runtime.onMessage.addListener((msg, sender, reply) => {
  const go = async () => {
    switch (msg?.type) {
      case 'state': return { ui, settings: await settings() }
      case 'answer': waiting.get(msg.id)?.(msg.answer); return { ok: true }
      case 'start-job': return startJob(msg)
      case 'stop-job': return stopJob(msg.id)
      case 'record-start': return recordStart()
      case 'record-stop': return recordStop()
      case 'replay': return replay(msg.shortcut, {})
      case 'schedules-changed': await reschedule(); return { ok: true }
      case 'bridge': void bridgeLoop(); return { ok: true }
      case 'open-app': return openApp()
      case 'run-tool': return handle({ tool: msg.tool, args: msg.args || {}, job: null })
      case 'rec-step': {
        if (ui.recording && sender.tab?.id === ui.recording.tabId) { ui.recording.steps.push(msg.step); await saveUi() }
        return { ok: true }
      }
      default: return { error: 'unknown request' }
    }
  }
  go().then(reply, (e) => reply({ error: String(e.message || e), origin: e.origin }))
  return true
})

// A recorded tab that moved to a new page: keep recording there, and note the page as a step.
api.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (ui.recording && tabId === ui.recording.tabId && change.status === 'complete') {
    const steps = ui.recording.steps
    const last = steps[steps.length - 1]
    if (tab.url && tab.url !== ui.recording.startUrl && !(last && last.kind === 'navigate' && last.url === tab.url) && !(last && last.url === tab.url && last.kind !== 'navigate')) {
      // A page reached by a click is replayed by the click; only an address typed in the bar becomes a navigate step.
      if (!last || last.kind === 'navigate' || change.url) steps.push({ kind: 'navigate', url: tab.url })
    }
    void inPage(tabId, 'record', { on: true }).catch(() => {})
    void saveUi()
  }
})

api.debugger.onEvent.addListener(onDebuggerEvent)
api.debugger.onDetach.addListener((source, reason) => {
  onDebuggerDetach(source)
  // The person pressed Cancel on Chrome's "is debugging this browser" bar: that is a stop.
  if (reason === 'canceled_by_user') { for (const id of Object.keys(state.jobs)) if (!id.startsWith('_')) void stopJob(id) }
})

api.notifications?.onClicked.addListener(async () => {
  const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true })
  if (tab) { try { await api.sidePanel.open({ windowId: tab.windowId }) } catch { /* needs a click on the icon */ } }
})

// One click on the icon opens the side panel.
api.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})

// "Open NeuroClaw" (side panel, Settings) and the toolbar click where the side panel is not available (older Chrome):
// back to the tab that already has the server or the launcher open, or the launcher tab, which finds the server.
// browser-ok: the browser extension's job is to open NeuroClaw in the browser it lives in.
const launcher = api.runtime.getURL('app.html')
const urlOf = (tab) => tab.url || tab.pendingUrl || ''
const sameOrigin = (u, origin) => { try { return new URL(u).origin === origin } catch { return false } }
async function focus(tab) { await api.tabs.update(tab.id, { active: true }); await api.windows.update(tab.windowId, { focused: true }); return tab.id }
let inFlight = null
function openLauncher() { inFlight ??= openOnce().finally(() => { inFlight = null }); return inFlight }
async function openOnce() {
  const origin = await serverUrl()
  const { launcherTab } = await api.storage.session.get('launcherTab')
  if (typeof launcherTab === 'number') {
    try { const t = await api.tabs.get(launcherTab); const u = urlOf(t); if (!u || u.startsWith(launcher) || sameOrigin(u, origin)) return focus(t) } catch { /* closed */ }
  }
  const open = (await api.tabs.query({})).find((t) => sameOrigin(urlOf(t), origin))
  if (open) return focus(open)
  const created = await api.tabs.create({ url: launcher })
  await api.storage.session.set({ launcherTab: created.id })
  return created.id
}
const openApp = openLauncher
// With the side panel set to open on a click, Chrome does not send this event; it is the fallback.
chrome.action.onClicked.addListener(openLauncher)
globalThis.openLauncher = openLauncher

api.runtime.onInstalled.addListener(() => { void reschedule() })
api.runtime.onStartup.addListener(() => { void reschedule() })
api.alarms.create('nc-wake', { periodInMinutes: 1 })
api.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.bridge?.newValue) void bridgeLoop(); if (area === 'local' && ch.server) controller?.abort() })

// Release the debugging connection when no job is running, so Chrome's bar goes away.
setInterval(async () => {
  try {
    const { running = [] } = await fetch(`${await serverUrl()}/api/browser/status`, { credentials: 'include' }).then(r => r.json())
    if (!running.length && !recorder.on && !ui.approvals.length && !ui.waits.length) await detachAll()
  } catch { /* offline */ }
}, 30_000)

void loadState().then(() => bridgeLoop())
// For the tests: reachable from the service worker's console.
Object.assign(globalThis, { ncHandle: handle, ncState: state, ncUi: ui, ncReplay: replay, ncStartJob: startJob, ncAddFrame: addFrame, ncAttach: attach, ncSitePolicy: sitePolicy })
