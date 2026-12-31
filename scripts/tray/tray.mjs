/**
 * tray.mjs -- NeuroClaw's icon in the desktop's top bar (the menu bar, system tray or panel), on any Linux desktop.
 * Node built-ins only; it talks D-Bus itself (scripts/tray/dbus.mjs).
 *
 * How it shows up, by desktop:
 *   - Every desktop with a StatusNotifierItem host (KDE Plasma, Xfce, Cinnamon, MATE, LXQt, Budgie, Ubuntu's GNOME,
 *     GNOME with the AppIndicator extension, sway/Hyprland with waybar, and others): the icon is a
 *     StatusNotifierItem (org.kde.StatusNotifierItem) with a com.canonical.dbusmenu menu, registered with
 *     org.kde.StatusNotifierWatcher. If the host starts later (a panel restart), the icon registers again.
 *   - Plain GNOME has no tray at all. There NeuroClaw writes its own small GNOME Shell extension
 *     (scripts/tray/gnome-extension.mjs, into ~/.local/share/gnome-shell/extensions/neuroclaw-tray@neuroclaw.local)
 *     and turns it on; it reads the same menu through io.neuroclaw.Tray on this connection. GNOME loads a newly
 *     installed extension at the next sign-in. NEUROCLAW_TRAY_GNOME=0 skips it.
 *   - Anything else (a bare X11 window manager with only an old XEmbed tray): no icon, and the reason is logged.
 *
 * The icon: the app's ring in soft silver (scripts/tray/icon.mjs), dimmed while the engine starts, pink if it stopped,
 * with a white dot when the AI did things by itself that you have not looked at yet (the quiet dot, Ctrl+Alt+L).
 * Clicking it opens NeuroClaw's own window (never a browser). The menu shows the status and the actions.
 *
 * NEUROCLAW_TRAY=0 turns the icon off.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bus, variant } from './dbus.mjs';
import { SOLIDS, THINK_FRAMES, drawIcon, encodePng, ringOutline, toArgb } from './icon.mjs';
import { FOLDER_EXTENSIONS, GNOME_UUID, gnomeExtensionFiles } from './gnome-extension.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNI_PATH = '/StatusNotifierItem';
const MENU_PATH = '/MenuBar';
const SIZES = [16, 22, 24, 32, 48];
const OWN_PATH = '/io/neuroclaw/Tray';
const OWN_NAME = 'io.neuroclaw.Tray';
const userDataDir = () => process.env.CORONA_DATA_DIR || path.join(homedir(), '.neuroclaw');

/** The menu for a status. Pure, so it can be tested. Ids are stable: the dbusmenu host keys on them. */
export function menuItems(s) {
  const items = [];
  items.push({ id: 1, label: s.headline || 'NeuroClaw', enabled: false });
  for (const [k, line] of (s.lines ?? []).slice(0, 3).entries()) items.push({ id: 2 + k, label: line, enabled: false });
  items.push({ id: 9, separator: true });
  items.push({ id: 10, label: s.hidden ? 'Show NeuroClaw' : 'Open NeuroClaw', action: 'open' });
  items.push({ id: 11, label: 'Quick ask (Ctrl+Alt+Space)', action: 'popup', enabled: s.state === 'ready' });
  items.push({ id: 13, label: 'Start voice', action: 'voice', enabled: s.state === 'ready' });
  if (s.unseen > 0) items.push({ id: 12, label: `What it did by itself (${s.unseen} new)`, action: 'activity' });
  items.push({ id: 19, separator: true });
  items.push({ id: 20, label: 'Keep running here when the window closes', toggle: true, checked: !!s.keepRunning, action: 'keep' });
  items.push({ id: 21, label: 'Start at login', toggle: true, checked: !!s.startAtLogin, action: 'login' });
  if (s.desktopIcon !== undefined) items.push({ id: 23, label: 'Icon on the desktop', toggle: true, checked: s.desktopIcon, action: 'desktop' });
  items.push({ id: 22, label: 'Rim around the screen with Quick ask', toggle: true, checked: s.popupLine !== false, action: 'line' });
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
 * Start the icon. `onAction(action)` is called with 'open', 'popup', 'voice', 'activity', 'keep', 'login', 'desktop', 'line' or 'quit'.
 * Resolves to a handle { backend, reason, update(status), close() }, or null when there is no session bus.
 */
export async function startTray({ onAction, log = () => {}, env = process.env, dataDir = userDataDir(), run = spawnSync, iconSvg = [path.join(HERE, '..', '..', 'public', 'icon.svg'), path.join(HERE, 'ring.svg')].find((p) => existsSync(p)) } = {}) {
  if (env.NEUROCLAW_TRAY === '0') { log('menu bar icon: off (NEUROCLAW_TRAY=0)'); return null; }
  let bus;
  try { bus = await Bus.connect(); } catch (e) { log(`menu bar icon: no session bus (${e.message})`); return null; }

  const outline = ringOutline(iconSvg);
  const cache = new Map();
  const iconFor = (state, badge, frame = 0, solid = 8) => {
    const key = `${state}-${badge ?? 'none'}${state === 'thinking' ? `-${solid}-${frame}` : ''}`;
    if (!cache.has(key)) {
      // The PNG is only for the GNOME extension (it shows an icon from a file); the tray gets the pixels.
      const png = path.join(dataDir, 'tray', `icon-${key}.png`);
      try { mkdirSync(path.dirname(png), { recursive: true }); writeFileSync(png, encodePng(48, drawIcon(48, outline, { state, badge, frame, solid }))); } catch { /* GNOME shows no icon then */ }
      cache.set(key, { key, png, pix: SIZES.map((n) => [n, n, toArgb(drawIcon(n, outline, { state, badge, frame, solid }))]) });
    }
    return cache.get(key);
  };

  let status = { state: 'starting', headline: 'NeuroClaw is starting…', lines: [], unseen: 0, keepRunning: false, startAtLogin: false, popupLine: true, hidden: false };
  let revision = 1;
  const badgeOf = (s) => (s.state === 'error' ? null : s.unseen > 0 ? 'unseen' : null);
  // While the AI makes a reply the icon plays its thinking frames (icon.mjs) and the tooltip says so.
  let thinking = false; let frame = 0; let spin = null; let power = 8; // power: which solid, 0..17 (icon.mjs SOLIDS; 8 is the icosahedron, the default dial)
  const shownState = () => (thinking && status.state === 'ready' ? 'thinking' : status.state);
  const cur = () => iconFor(shownState(), badgeOf(status), frame, power);
  const thinkingLine = () => (SOLIDS[power] ? `NeuroClaw is thinking… (${SOLIDS[power].name}, ${SOLIDS[power].faces} faces)` : 'NeuroClaw is thinking…');
  const items = () => menuItems(thinking && status.state === 'ready' ? { ...status, headline: thinkingLine() } : status);
  const tooltip = () => [thinking && status.state === 'ready' ? thinkingLine() : status.headline, ...status.lines].join('\n');

  const props = () => {
    const ic = cur();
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

  // ── the same menu for NeuroClaw's own GNOME Shell extension (plain GNOME has no tray) ──
  bus.export(OWN_PATH, {
    __xml: propsXml(OWN_NAME, '<method name="GetState"><arg type="s" direction="out"/></method><method name="Click"><arg type="i" direction="in"/></method><method name="Activate"/><signal name="Changed"/>'),
    [OWN_NAME]: {
      GetState() { return ['s', [JSON.stringify({ icon: cur().png, tooltip: tooltip(), items: items() })]]; },
      Click([id]) { clickId(id); return ['', []]; },
      Activate() { fire('open'); return ['', []]; },
    },
  });

  const serviceName = `org.kde.StatusNotifierItem-${process.pid}-1`;
  await bus.dbus('RequestName', 'su', [serviceName, 4]).catch(() => {});

  const watcherUp = async () => { try { const [has] = await bus.dbus('NameHasOwner', 's', ['org.kde.StatusNotifierWatcher']); return has; } catch { return false; } };
  const register = () => bus.call({ destination: 'org.kde.StatusNotifierWatcher', path: '/StatusNotifierWatcher', interface: 'org.kde.StatusNotifierWatcher', member: 'RegisterStatusNotifierItem', signature: 's', body: [serviceName] });
  const handle = { backend: 'none', reason: '', update: () => {}, thinking: () => {}, close: () => {}, bus };

  // A panel restarting starts a new watcher: register with it again.
  await bus.dbus('AddMatch', 's', ["type='signal',sender='org.freedesktop.DBus',interface='org.freedesktop.DBus',member='NameOwnerChanged',arg0='org.kde.StatusNotifierWatcher'"]).catch(() => {});
  bus.on('signal', (m) => {
    if (m.member === 'NameOwnerChanged' && m.body[0] === 'org.kde.StatusNotifierWatcher' && m.body[2]) {
      register().then(() => {
        if (handle.backend === 'gnome-extension') bus.dbus('ReleaseName', 's', [OWN_NAME]).catch(() => {}); // a real tray now: no second icon
        handle.backend = 'sni'; handle.reason = ''; log('menu bar icon: a tray appeared, icon added');
      }, () => {});
    }
  });

  if (await watcherUp()) {
    try { await register(); handle.backend = 'sni'; } catch (e) { handle.reason = `the tray refused the icon (${e.message})`; }
  }
  if (handle.backend === 'none' && desktopName(env).includes('gnome')) {
    const r = installGnomeExtension({ log, env, run });
    handle.backend = r.ok ? 'gnome-extension' : 'none';
    handle.reason = r.note;
    // The extension shows its button only while this name is held, so the icon is never there twice.
    if (r.ok) {
      await bus.dbus('RequestName', 'su', [OWN_NAME, 4]).catch(() => {});
      // Ask the running Shell to load it now. It can when it has already seen the folder (a later start of NeuroClaw);
      // a brand-new folder needs the next sign-in. Adding it to enabled-extensions alone did not load it on GNOME 46.
      await bus.call({ destination: 'org.gnome.Shell', path: '/org/gnome/Shell', interface: 'org.gnome.Shell.Extensions', member: 'EnableExtension', signature: 's', body: [GNOME_UUID], timeoutMs: 3000 }).catch(() => {});
    }
  } else if (handle.backend === 'none' && !handle.reason) {
    handle.reason = 'this desktop has no tray that takes StatusNotifierItem icons (nothing owns org.kde.StatusNotifierWatcher); the icon appears if one starts';
  }
  log(`menu bar icon: ${handle.backend}${handle.reason ? ` (${handle.reason})` : ''}`);

  handle.update = (next) => {
    const before = JSON.stringify([status, cur().key]);
    status = { ...status, ...next };
    if (JSON.stringify([status, cur().key]) === before) return;
    revision += 1;
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewIcon');
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewAttentionIcon');
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewToolTip');
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewStatus', 's', [props().Status.value]);
    bus.signal(MENU_PATH, 'com.canonical.dbusmenu', 'LayoutUpdated', 'ui', [revision, 0]);
    bus.signal(OWN_PATH, OWN_NAME, 'Changed');
  };
  // thinking(true, solid) starts the frames of that solid (a new picture every 125 ms), thinking(false) puts the still icon back.
  handle.thinking = (on, solid = 8) => {
    on = !!on;
    const level = Math.max(0, Math.min(Math.max(0, SOLIDS.length - 1), Number(solid) | 0));
    if (on === thinking && (!on || level === power)) return;
    const was = thinking;
    thinking = on; power = level;
    const changed = () => {
      bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewIcon');
      bus.signal(OWN_PATH, OWN_NAME, 'Changed');
    };
    if (on && was) { /* the same frames, another solid */ } else if (on) {
      spin = setInterval(() => { frame = (frame + 1) % THINK_FRAMES; changed(); }, 125);
      spin.unref?.();
    } else { clearInterval(spin); spin = null; frame = 0; }
    changed();
    bus.signal(SNI_PATH, 'org.kde.StatusNotifierItem', 'NewToolTip');
    revision += 1;
    bus.signal(MENU_PATH, 'com.canonical.dbusmenu', 'LayoutUpdated', 'ui', [revision, 0]);
  };
  handle.close = () => { clearInterval(spin); try { bus.close(); } catch { /* gone */ } };
  return handle;
}

/** The GNOME Shell major version, from `gnome-shell --version` ("GNOME Shell 47.2"), or 0. */
function gnomeShellVersion() {
  try {
    const r = spawnSync('gnome-shell', ['--version'], { encoding: 'utf8', timeout: 5000 });
    return Number(/(\d+)\./.exec(r.stdout || '')?.[1]) || 0;
  } catch { return 0; }
}

/**
 * Plain GNOME draws no icons on the desktop, so NeuroClaw's own extension draws its icon there, also on a GNOME that has
 * a tray. Not needed when an extension that shows the whole desktop folder is on (Ubuntu's session has one).
 */
export function showDesktopIconOnGnome({ log = () => {}, env = process.env, run = spawnSync, ...rest } = {}) {
  if (!desktopName(env).includes('gnome')) return false;
  const on = run('gnome-extensions', ['list', '--enabled'], { encoding: 'utf8', timeout: 5000 });
  const running = String(on.stdout || '').split('\n').map((l) => l.trim());
  if (FOLDER_EXTENSIONS.some((uuid) => running.includes(uuid))) return false;
  return installGnomeExtension({ log, env, run, ...rest }).ok;
}

/**
 * Write NeuroClaw's own GNOME Shell extension (its top bar icon and its desktop icon) and turn it on. Touches only
 * ~/.local/share/gnome-shell/extensions/<uuid> and adds the uuid to org.gnome.shell enabled-extensions.
 */
export function installGnomeExtension({ log = () => {}, env = process.env, version = gnomeShellVersion(), home = homedir(), run = spawnSync } = {}) {
  if (env.NEUROCLAW_TRAY_GNOME === '0') return { ok: false, note: 'GNOME has no tray, and the GNOME extension is off (NEUROCLAW_TRAY_GNOME=0)' };
  const dir = path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'gnome-shell', 'extensions', GNOME_UUID);
  const files = gnomeExtensionFiles(version || 45);
  let changed = false;
  try {
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      const p = path.join(dir, name);
      if (!existsSync(p) || readFileSync(p, 'utf8') !== text) { writeFileSync(p, text); changed = true; }
    }
  } catch (e) { return { ok: false, note: `could not write the GNOME extension (${e.message})` }; }
  // On: add it to the enabled list (what `gnome-extensions enable` does) without touching the others.
  try {
    const cur = run('gsettings', ['get', 'org.gnome.shell', 'enabled-extensions'], { encoding: 'utf8', timeout: 5000 });
    if (cur.status === 0) {
      const list = [...String(cur.stdout).matchAll(/'([^']+)'/g)].map((m) => m[1]);
      if (!list.includes(GNOME_UUID)) {
        list.push(GNOME_UUID);
        run('gsettings', ['set', 'org.gnome.shell', 'enabled-extensions', `[${list.map((u) => `'${u}'`).join(', ')}]`], { timeout: 5000 });
        changed = true;
      }
    }
    run('gnome-extensions', ['enable', GNOME_UUID], { stdio: 'ignore', timeout: 5000 });
  } catch { /* no gsettings: the files are there for next time */ }
  const note = changed
    ? 'NeuroClaw added or updated its own small GNOME extension (top bar icon and desktop icon); GNOME loads it after you sign out and back in'
    : 'GNOME top bar extension';
  if (changed) log(`menu bar icon: ${note}`);
  return { ok: true, note, dir };
}
