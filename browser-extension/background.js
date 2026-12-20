// The toolbar action opens the Browser Agent side panel. The launcher remains available as a fallback.
import { DEFAULT_SERVER } from './connection.js'

const launcher = chrome.runtime.getURL('app.html')
const urlOf = (tab) => tab.url || tab.pendingUrl || ''

async function focus(tab) {
  await chrome.tabs.update(tab.id, { active: true })
  await chrome.windows.update(tab.windowId, { focused: true })
  return tab.id
}

let inFlight = null
function openLauncher() {
  inFlight ??= openOnce().finally(() => { inFlight = null })
  return inFlight
}

const sameOrigin = (url, origin) => { try { return new URL(url).origin === origin } catch { return false } }

async function openOnce() {
  const { server } = await chrome.storage.local.get('server')
  const origin = typeof server === 'string' && server ? server : DEFAULT_SERVER
  const { launcherTab } = await chrome.storage.session.get('launcherTab')
  if (typeof launcherTab === 'number') {
    try {
      const t = await chrome.tabs.get(launcherTab)
      const u = urlOf(t)
      if (!u || u.startsWith(launcher) || sameOrigin(u, origin)) return focus(t)
    } catch { /* closed */ }
  }
  const tabs = await chrome.tabs.query({})
  const open = tabs.find((t) => sameOrigin(urlOf(t), origin))
  if (open) return focus(open)
  const mine = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).find((c) => (c.documentUrl || '').startsWith(launcher))
  if (mine) return focus({ id: mine.tabId, windowId: mine.windowId })
  const created = await chrome.tabs.create({ url: launcher })
  await chrome.storage.session.set({ launcherTab: created.id })
  return created.id
}

chrome.action.onClicked.addListener(openLauncher)
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith('browser-task-')) return
  const { browserSchedules = [] } = await chrome.storage.local.get('browserSchedules')
  const task = browserSchedules.find((item) => item.id === alarm.name)
  if (task) {
    await chrome.notifications.create(alarm.name, {
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: 'NeuroClaw browser task',
      message: task.name,
      priority: 1
    })
  }
})

globalThis.openLauncher = openLauncher
