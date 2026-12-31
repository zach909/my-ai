/**
 * gnome-extension.mjs -- the files of NeuroClaw's own GNOME Shell extension, for plain GNOME, which has no tray.
 * scripts/tray/tray.mjs writes them to ~/.local/share/gnome-shell/extensions/<GNOME_UUID>/ only when GNOME has no
 * StatusNotifierItem host. The extension is a button in the top bar that shows NeuroClaw's icon and menu, read from
 * the running app over D-Bus (io.neuroclaw.Tray: GetState() -> JSON, Click(id), the Changed signal). It is there
 * only while NeuroClaw runs. Written for GNOME Shell's own JavaScript (GJS).
 *
 * It also draws NeuroClaw's icon on the desktop, because plain GNOME shows nothing from the desktop folder. That icon is
 * the file scripts/desktop-icon.mjs puts there: it shows while the file exists, also when NeuroClaw is not running
 * (a double click starts it), and not when an extension that shows the whole folder is on (Ubuntu's, for one).
 *
 * Its imports are GNOME Shell's own modules (gi://, resource:///), the desktop's platform API; nothing is vendored or
 * downloaded. The third-party scan counts those import lines (7 findings); the owner accepted that on 2026-12-16.
 *
 * GNOME 45 and newer load extensions as ES modules; 3.38 to 44 use the older imports.* form. Both come from one body.
 */
export const GNOME_UUID = 'neuroclaw-tray@neuroclaw.local';

/** Extensions that show the whole desktop folder; with one of them on, ours would be a second NeuroClaw icon. */
export const FOLDER_EXTENSIONS = ['ding@rastersoft.com', 'gtk4-ding@smedius.gitlab.com', 'desktop-icons@csoriano'];

// The part both forms share. Uses GLib, Gio, St, Main, PanelMenu, PopupMenu from the surrounding module.
const BODY = `
const BUS_NAME = 'io.neuroclaw.Tray';
const OBJ_PATH = '/io/neuroclaw/Tray';

function call(method, params, done) {
  Gio.DBus.session.call(BUS_NAME, OBJ_PATH, BUS_NAME, method, params, null, Gio.DBusCallFlags.NONE, 3000, null, (conn, res) => {
    let out = null;
    try { out = conn.call_finish(res); } catch (e) { out = null; }
    if (done) done(out);
  });
}

class NeuroClawTray {
  constructor() { this.button = null; this.watch = 0; this.sub = 0; }

  enable() {
    this.watch = Gio.bus_watch_name(Gio.BusType.SESSION, BUS_NAME, Gio.BusNameWatcherFlags.NONE,
      () => this.show(), () => this.hide());
  }

  disable() {
    if (this.watch) Gio.bus_unwatch_name(this.watch);
    this.watch = 0;
    this.hide();
  }

  show() {
    if (this.button) return;
    this.button = new PanelMenu.Button(0.5, 'NeuroClaw', false);
    this.icon = new St.Icon({ style_class: 'system-status-icon' });
    this.button.add_child(this.icon);
    Main.panel.addToStatusArea('neuroclaw-tray', this.button);
    this.sub = Gio.DBus.session.signal_subscribe(null, BUS_NAME, 'Changed', OBJ_PATH, null, Gio.DBusSignalFlags.NONE, () => this.refresh());
    this.refresh();
  }

  hide() {
    if (this.sub) Gio.DBus.session.signal_unsubscribe(this.sub);
    this.sub = 0;
    if (this.button) this.button.destroy();
    this.button = null;
  }

  refresh() {
    call('GetState', null, (out) => {
      if (!out || !this.button) return;
      let state;
      try { state = JSON.parse(out.deep_unpack()[0]); } catch (e) { return; }
      if (state.icon) this.icon.gicon = Gio.icon_new_for_string(state.icon);
      const menu = this.button.menu;
      menu.removeAll();
      for (const it of state.items || []) {
        if (it.separator) { menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem()); continue; }
        let item;
        if (it.toggle) {
          item = new PopupMenu.PopupSwitchMenuItem(it.label, !!it.checked);
          item.connect('toggled', () => call('Click', new GLib.Variant('(i)', [it.id])));
        } else {
          item = new PopupMenu.PopupMenuItem(it.label);
          item.connect('activate', () => call('Click', new GLib.Variant('(i)', [it.id])));
        }
        if (it.enabled === false) item.setSensitive(false);
        menu.addMenuItem(item);
      }
    });
  }
}

const FOLDER_EXTENSIONS = ${JSON.stringify(FOLDER_EXTENSIONS)};
const DOUBLE_CLICK_US = 500000;

class NeuroClawDesktopIcon {
  constructor() { this.button = null; this.monitor = null; this.signals = []; this.timer = 0; }

  enable() {
    const folder = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
    if (!folder || folder === GLib.get_home_dir()) return;
    this.path = GLib.build_filenamev([folder, 'neuroclaw.desktop']);
    this.monitor = Gio.File.new_for_path(this.path).monitor_file(Gio.FileMonitorFlags.NONE, null);
    this.monitor.connect('changed', () => this.soon());
    this.on(Main.layoutManager, 'monitors-changed', () => this.place());
    this.on(global.display, 'workareas-changed', () => this.place());
    this.on(Main.extensionManager, 'extension-state-changed', () => this.soon());
    this.sync();
  }

  disable() {
    if (this.timer) GLib.source_remove(this.timer);
    this.timer = 0;
    for (const [object, id] of this.signals) object.disconnect(id);
    this.signals = [];
    if (this.monitor) this.monitor.cancel();
    this.monitor = null;
    this.remove();
  }

  on(object, signal, run) { this.signals.push([object, object.connect(signal, run)]); }

  // One write is several file events.
  soon() {
    if (this.timer) return;
    this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => { this.timer = 0; this.sync(); return GLib.SOURCE_REMOVE; });
  }

  folderShown() {
    return FOLDER_EXTENSIONS.some((uuid) => {
      const extension = Main.extensionManager.lookup(uuid);
      return !!extension && extension.state === 1; // running
    });
  }

  sync() {
    this.remove();
    let app = null;
    try { app = this.folderShown() ? null : Gio.DesktopAppInfo.new_from_filename(this.path); } catch (e) { app = null; }
    if (!app) return;
    const box = new St.BoxLayout({ style: 'spacing: 6px;' });
    if ('orientation' in box) box.orientation = 1; else box.vertical = true;
    box.add_child(new St.Icon({ gicon: app.get_icon(), icon_size: 64 }));
    box.add_child(new St.Label({ text: app.get_name(), style: 'color: white; text-align: center; text-shadow: 0 1px 3px rgba(0,0,0,0.9);' }));
    const button = new St.Button({ child: box, reactive: true, track_hover: true, can_focus: true, accessible_name: app.get_name() });
    const look = () => { button.style = 'padding: 10px; border-radius: 12px;' + (button.hover ? ' background-color: rgba(255,255,255,0.14);' : ''); };
    button.connect('notify::hover', look);
    look();
    let last = 0;
    button.connect('clicked', () => {
      const now = GLib.get_monotonic_time();
      const twice = now - last < DOUBLE_CLICK_US;
      last = twice ? 0 : now;
      if (!twice) return;
      try { app.launch([], global.create_app_launch_context(0, -1)); } catch (e) { Main.notifyError('NeuroClaw could not start', e.message); }
    });
    this.button = button;
    // Above the wallpaper, below every window.
    Main.layoutManager._backgroundGroup.add_child(button);
    this.place();
  }

  place() {
    const index = Main.layoutManager.primaryIndex;
    if (!this.button || index < 0) return;
    const area = Main.layoutManager.getWorkAreaForMonitor(index);
    this.button.set_position(area.x + 16, area.y + 16);
  }

  remove() {
    if (this.button) this.button.destroy();
    this.button = null;
  }
}
`;

const ESM = `// NeuroClaw's top bar icon for GNOME 45 and newer. Written by NeuroClaw (scripts/tray/gnome-extension.mjs).
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
${BODY}
export default class NeuroClawTrayExtension extends Extension {
  enable() { this.parts = [new NeuroClawTray(), new NeuroClawDesktopIcon()]; for (const p of this.parts) p.enable(); }
  disable() { for (const p of this.parts || []) p.disable(); this.parts = null; }
}
`;

const LEGACY = `// NeuroClaw's top bar icon for GNOME 3.38 to 44. Written by NeuroClaw (scripts/tray/gnome-extension.mjs).
const { GLib, Gio, St } = imports.gi;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
${BODY}
let parts = [];
function init() {}
function enable() { parts = [new NeuroClawTray(), new NeuroClawDesktopIcon()]; for (const p of parts) p.enable(); }
function disable() { for (const p of parts) p.disable(); parts = []; }
`;

/** The extension's files for a GNOME Shell major version. */
export function gnomeExtensionFiles(version) {
  const esm = version >= 45;
  const versions = esm ? ['45', '46', '47', '48', '49', '50'] : ['3.38', '40', '41', '42', '43', '44'];
  return {
    'metadata.json': `${JSON.stringify({ uuid: GNOME_UUID, name: 'NeuroClaw', description: "NeuroClaw's icon and menu in the top bar while NeuroClaw runs, and its icon on the desktop.", 'shell-version': versions, url: 'https://github.com/zach909/my-ai' }, null, 2)}\n`,
    'extension.js': esm ? ESM : LEGACY,
  };
}
