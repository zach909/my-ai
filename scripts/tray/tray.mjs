/**
 * tray.mjs -- NeuroClaw's icon in the desktop's top bar (the menu bar, system tray or panel), on any Linux desktop.
 * Node built-ins only; it talks D-Bus itself (scripts/tray/dbus.mjs).
 *
 * How it shows up, by desktop:
 *   - Every desktop with a StatusNotifierItem host (KDE Plasma, Xfce, Cinnamon, MATE, LXQt, Budgie, Ubuntu's GNOME,
 *     GNOME with the AppIndicator extension, sway/Hyprland with waybar, and others): the icon is a
 *     StatusNotifierItem (org.kde.StatusNotifierItem) with a com.canonical.dbusmenu menu, registered with
 *     org.kde.StatusNotifierWatcher. If the host starts later (a panel restart), the icon registers again.
 *   - Plain GNOME has no tray at all: the icon shows once the "AppIndicator and KStatusNotifierItem Support" GNOME
 *     extension is on (Debian and Ubuntu package it as gnome-shell-extension-appindicator; Ubuntu has it on already).
 *     Until then the launcher logs that, and the icon appears by itself the moment a tray starts.
 *   - Anything else (a bare X11 window manager with only an old XEmbed tray): no icon, and the reason is logged.
 *
 * The icon: the app's ring in soft silver (scripts/tray/icon.mjs), dimmed while the engine starts, pink if it stopped,
 * with a white dot when the AI did things by itself that you have not looked at yet (the quiet dot, Ctrl+Alt+L).
 * Clicking it opens NeuroClaw's own window (never a browser). The menu shows the status and the actions.
 *
 * NEUROCLAW_TRAY=0 turns the icon off.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bus, variant } from './dbus.mjs';
import { drawIcon, ringOutline, toArgb } from './icon.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNI_PATH = '/StatusNotifierItem';
const MENU_PATH = '/MenuBar';
const SIZES = [16, 22, 24, 32, 48];

/** The menu for a status. Pure, so it can be tested. Ids are stable: the dbusmenu host keys on them. */
export function menuItems(s) {
  const items = [];
  items.push({ id: 1, label: s.headline || 'NeuroClaw', enabled: false });
  for (const [k, line] of (s.lines ?? []).slice(0, 3).entries()) items.push({ id: 2 + k, label: line, enabled: false });
  items.push({ id: 9, separator: true });
  items.push({ id: 10, label: s.hidden ? 'Show NeuroClaw' : 'Open NeuroClaw', action: 'open' });
  items.push({ id: 11, label: 'Quick ask (Ctrl+Alt+Space)', action: 'popup', enabled: s.state === 'ready' });
  if (s.unseen > 0) items.push({ id: 12, label: `What it did by itself (${s.unseen} new)`, action: 'activity' });
  items.push({ id: 19, separator: true });
  items.push({ id: 20, label: 'Keep running here when the window closes', toggle: true, checked: !!s.keepRunning, action: 'keep' });
  items.push({ id: 29, separator: true });
  items.push({ id: 30, label: 'Quit NeuroClaw', action: 'quit' });
  return items;
}

/** One line for the tooltip, from the engine's /api/status and /api/autonomy answers. Pure, so it can be tested. */
export function describeStatus({ status, autonomy, starting, failed }) {
  if (failed) return { state: 'error', headline: 'NeuroClaw stopped', lines: [String(failed).slice(0, 80)], unseen: 0 };
  if (starting || !status) return { state: 'starting', headline: 'NeuroClaw is starting…', lines: [], unseen: 0 };
  const lines = [];
  const om = status.openModel;
  if (om && om.state) {
    const name = om.model ? String(om.model) : 'open model';
    lines.push(om.state === 'ready' ? `Replies: ${name} (ready)`
      : om.state === 'off' ? 'Replies: the mesh (open model off)'
        : `Replies: ${name} (${om.state}${typeof om.progress === 'number' ? ` ${Math.round(om.progress * 100)}%` : ''})`);
  }
  let unseen = 0;
  if (autonomy && !autonomy.error) {
    unseen = Number(autonomy.unseen) || 0;
    if (autonomy.killed) lines.push('Autonomy stopped (stop switch)');
    else if (autonomy.on) lines.push(`Autonomy: ${autonomy.level || 'ask'}${unseen ? `, ${unseen} new` : ''}`);
  }
  return { state: 'ready', headline: status.running === false ? 'NeuroClaw is idle' : 'NeuroClaw is running', lines, unseen };
}

/** Which desktop this is, from XDG_CURRENT_DESKTOP / DESKTOP_SESSION. */
export function desktopName(env = process.env) {
  return String(env.XDG_CURRENT_DESKTOP || env.XDG_SESSION_DESKTOP || env.DESKTOP_SESSION || '').toLowerCase();
}

/**
 * Start the icon. `onAction(action)` is called with 'open', 'popup', 'activity', 'keep' or 'quit'.
 * Resolves to a handle { backend, reason, update(status), close() }, or null when there is no session bus.
 */
export async function startTray({ onAction, log = () => {}, env = process.env, iconSvg = [path.join(HERE, '..', '..', 'public', 'icon.svg'), path.join(HERE, 'ring.svg')].find((p) => existsSync(p)) } = {}) {
  if (env.NEUROCLAW_TRAY === '0') { log('menu bar icon: off (NEUROCLAW_TRAY=0)'); return null; }
  let bus;
  try { bus = await Bus.connect(); } catch (e) { log(`menu bar icon: no session bus (${e.message})`); return null; }

  const outline = ringOutline(iconSvg);
  const cache = new Map();
  const iconFor = (state, badge) => {
    const key = `${state}-${badge ?? 'none'}`;
    if (!cache.has(key)) cache.set(key, { key, pix: SIZES.map((n) => [n, n, toArgb(drawIcon(n, outline, { state, badge }))]) });
    return cache.get(key);
  };

  let status = { state: 'starting', headline: 'NeuroClaw is starting…', lines: [], unseen: 0, keepRunning: false, hidden: false };
  let revision = 1;
  const badgeOf = (s) => (s.state === 'error' ? null : s.unseen > 0 ? 'unseen' : null);
  const items = () => menuItems(status);
  const tooltip = () => [status.headline, ...status.lines].join('\n');

  const props = () => {
    const ic = iconFor(status.state, badgeOf(status));
    return {
      Category: variant('s', 'ApplicationStatus'),
      Id: variant('s', 'neuroclaw'),
      Title: variant('s', 'NeuroClaw'),
      Status: variant('s', status.unseen > 0 || status.state === 'error' ? 'NeedsAttention' : 'Active'),
      WindowId: variant('i', 0),
      IconName: variant('s', ''),
      IconThemePath: variant('s', ''),
      IconPixmap: variant('a(iiay)', ic.pix),
      OverlayIconName: variant('s', ''),
      OverlayIconPixmap: variant('a(iiay)', []),
      AttentionIconName: variant('s', ''),
      AttentionIconPixmap: variant('a(iiay)', ic.pix),
      AttentionMovieName: variant('s', ''),
      ToolTip: variant('(sa(iiay)ss)', ['', [], 'NeuroClaw', tooltip()]),
      ItemIsMenu: variant('b', false),
      Menu: variant('o', MENU_PATH),
    };
  };

  const fire = (action) => { try { onAction?.(action); } catch (e) { log(`menu bar icon: ${action} failed: ${e.message}`); } };
  const clickId = (id) => { const it = items().find((x) => x.id === id); if (it?.action && it.enabled !== false) fire(it.action); };

  // ── the menu, as com.canonical.dbusmenu ──
  const itemProps = (it) => {
    if (it.separator) return { type: variant('s', 'separator') };
    const p = { label: variant('s', it.label.replace(/_/g, '__')), enabled: variant('b', it.enabled !== false), visible: variant('b', true) };
    if (it.toggle) { p['toggle-type'] = variant('s', 'checkmark'); p['toggle-state'] = variant('i', it.checked ? 1 : 0); }
    return p;
  };
  const layout = () => [0, { 'children-display': variant('s', 'submenu') }, items().map((it) => variant('(ia{sv}av)', [it.id, itemProps(it), []]))];
  const propsXml = (name, sigs) => `<interface name="${name}">${sigs}</interface>`;

  bus.export(MENU_PATH, {
    __xml: propsXml('com.canonical.dbusmenu', '<method name="GetLayout"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="as" direction="in"/><arg type="u" direction="out"/><arg type="(ia{sv}av)" direction="out"/></method><method name="GetGroupProperties"><arg type="ai" direction="in"/><arg type="as" direction="in"/><arg type="a(ia{sv})" direction="out"/></method><method name="GetProperty"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="out"/></method><method name="Event"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="in"/><arg type="u" direction="in"/></method><method name="EventGroup"><arg type="a(isvu)" direction="in"/><arg type="ai" direction="out"/></method><method name="AboutToShow"><arg type="i" direction="in"/><arg type="b" direction="out"/></method><method name="AboutToShowGroup"><arg type="ai" direction="in"/><arg type="ai" direction="out"/><arg type="ai" direction="out"/></method><signal name="LayoutUpdated"><arg type="u"/><arg type="i"/></signal><signal name="ItemsPropertiesUpdated"><arg type="a(ia{sv})"/><arg type="a(ias)"/></signal><property name="Version" type="u" access="read"/><property name="TextDirection" type="s" access="read"/><property name="Status" type="s" access="read"/><property name="IconThemePath" type="as" access="read"/>'),
    'com.canonical.dbusmenu': {
      GetLayout([parent]) {
        if (parent === 0) return ['u(ia{sv}av)', [revision, layout()]];
        const it = items().find((x) => x.id === parent);
        return ['u(ia{sv}av)', [revision, [parent, it ? itemProps(it) : {}, []]]];
      },
      GetGroupProperties([ids]) {
        const all = items();
        const pick = ids.length ? all.filter((it) => ids.includes(it.id)) : all;
        return ['a(ia{sv})', [pick.map((it) => [it.id, itemProps(it)])]];
      },
      GetProperty([id, name]) { const it = items().find((x) => x.id === id); const v = it ? itemProps(it)[name] : null; return ['v', [v ?? variant('s', '')]]; },
      Event([id, eventId]) { if (eventId === 'clicked') clickId(id); return ['', []]; },
      EventGroup([events]) { for (const [id, eventId] of events) if (eventId === 'clicked') clickId(id); return ['ai', [[]]]; },
      AboutToShow() { return ['b', [false]]; },
      AboutToShowGroup() { return ['aiai', [[], []]]; },
    },
    'org.freedesktop.DBus.Properties': {
      Get([, name]) { const p = menuProps()[name]; if (!p) throw new Error(`no property ${name}`); return ['v', [p]]; },
      GetAll() { return ['a{sv}', [menuProps()]]; },
    },
  });
  const menuProps = () => ({ Version: variant('u', 3), TextDirection: variant('s', 'ltr'), Status: variant('s', 'normal'), IconThemePath: variant('as', []) });

  // ── the item, as org.kde.StatusNotifierItem ──
  bus.export(SNI_PATH, {
    __xml: propsXml('org.kde.StatusNotifierItem', '<method name="Activate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method><method name="SecondaryActivate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method><method name="ContextMenu"><arg type="i" direction="in"/><arg type="i" direction="in"/></method><method name="Scroll"><arg type="i" direction="in"/><arg type="s" direction="in"/></method><signal name="NewIcon"/><signal name="NewAttentionIcon"/><signal name="NewToolTip"/><signal name="NewTitle"/><signal name="NewStatus"><arg type="s"/></signal><property name="Category" type="s" access="read"/><property name="Id" type="s" access="read"/><property name="Title" type="s" access="read"/><property name="Status" type="s" access="read"/><property name="WindowId" type="i" access="read"/><property name="IconName" type="s" access="read"/><property name="IconPixmap" type="a(iiay)" access="read"/><property name="AttentionIconPixmap" type="a(iiay)" access="read"/><property name="ToolTip" type="(sa(iiay)ss)" access="read"/><property name="ItemIsMenu" type="b" access="read"/><property name="Menu" type="o" access="read"/>'),
    'org.kde.StatusNotifierItem': {
      Activate() { fire('open'); return ['', []]; },
      SecondaryActivate() { fire('popup'); return ['', []]; },
      ContextMenu() { return ['', []]; },
      Scroll() { return ['', []]; },
    },
    'org.freedesktop.DBus.Properties': {
      Get([, name]) { const p = props()[name]; if (!p) throw new Error(`no property ${name}`); return ['v', [p]]; },
      GetAll() { return ['a{sv}', [props()]]; },
    },
  });

  const serviceName = `org.kde.StatusNotifierItem-${process.pid}-1`;
  await bus.dbus('RequestName', 'su', [serviceName, 4]).catch(() => {});

  const watcherUp = async () => { try { const [has] = await bus.dbus('NameHasOwner', 's', ['org.kde.StatusNotifierWatcher']); return has; } catch { return false; } };
  const register = () => bus.call({ destination: 'org.kde.StatusNotifierWatcher', path: '/StatusNotifierWatcher', interface: 'org.kde.StatusNotifierWatcher', member: 'RegisterStatusNotifierItem', signature: 's', body: [serviceName] });
  const handle = { backend: 'none', reason: '', update: () => {}, close: () => {}, bus };

  // A panel restarting starts a new watcher: register with it again.
  await bus.dbus('AddMatch', 's', ["type='signal',sender='org.freedesktop.DBus',interface='org.freedesktop.DBus',member='NameOwnerChanged',arg0='org.kde.StatusNotifierWatcher'"]).catch(() => {});
  bus.on('signal', (m) => {
    if (m.member === 'NameOwnerChanged' && m.body[0] === 'org.kde.StatusNotifierWatcher' && m.body[2]) {
      register().then(() => { handle.backend = 'sni'; handle.reason = ''; log('menu bar icon: a tray appeared, icon added'); }, () => {});
    }
  });

  if (await watcherUp()) {
    try { await register(); handle.backend = 'sni'; } catch (e) { handle.reason = `the tray refused the icon (${e.message})`; }
  }
  if (handle.backend === 'none' && desktopName(env).includes('gnome')) {
    handle.reason = 'plain GNOME has no tray: turn on the "AppIndicator and KStatusNotifierItem Support" extension (package gnome-shell-extension-appindicator) and the icon appears';
  } else if (handle.backend === 'none' && !handle.reason) {
    handle.reason = 'this desktop has no tray that takes StatusNotifierItem icons (nothing owns org.kde.StatusNotifierWatcher); the icon appears if one starts';
  }
  log(`menu bar icon: ${handle.backend}${handle.reason ? ` (${handle.reason})` : ''}`);

  handle.update = (next) => {
    const before = JSON.stringify([status, iconFor(status.state, badgeOf(status)).key]);
    status = { ...status, ...next };
    if (JSON.stringify([status, iconFor(status.state, badgeOf(status)).key]) === before) return;
    revision += 1;
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewIcon');
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewAttentionIcon');
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewToolTip');
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewStatus', 's', [props().Status.value]);
    bus.signal(MENU_PATH, 'com.canonical.dbusmenu', 'LayoutUpdated', 'ui', [revision, 0]);
  };
  handle.close = () => { try { bus.close(); } catch { /* gone */ } };
  return handle;
}
