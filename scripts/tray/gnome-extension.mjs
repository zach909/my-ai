/**
 * gnome-extension.mjs -- the files of NeuroClaw's own GNOME Shell extension, for plain GNOME, which has no tray.
 * scripts/tray/tray.mjs writes them to ~/.local/share/gnome-shell/extensions/<GNOME_UUID>/ only when GNOME has no
 * StatusNotifierItem host. The extension is a button in the top bar that shows NeuroClaw's icon and menu, read from
 * the running app over D-Bus (io.neuroclaw.Tray: GetState() -> JSON, Click(id), the Changed signal). It is there
 * only while NeuroClaw runs. Written for GNOME Shell's own JavaScript (GJS).
 *
 * Its imports are GNOME Shell's own modules (gi://, resource:///), the desktop's platform API; nothing is vendored or
 * downloaded. The third-party scan counts those import lines (7 findings); the owner accepted that on 2026-12-16.
 *
 * GNOME 45 and newer load extensions as ES modules; 3.38 to 44 use the older imports.* form. Both come from one body.
 */
export const GNOME_UUID = 'neuroclaw-tray@neuroclaw.local';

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
  enable() { this.tray = new NeuroClawTray(); this.tray.enable(); }
  disable() { if (this.tray) this.tray.disable(); this.tray = null; }
}
`;

const LEGACY = `// NeuroClaw's top bar icon for GNOME 3.38 to 44. Written by NeuroClaw (scripts/tray/gnome-extension.mjs).
const { GLib, Gio, St } = imports.gi;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
${BODY}
let tray = null;
function init() {}
function enable() { tray = new NeuroClawTray(); tray.enable(); }
function disable() { if (tray) tray.disable(); tray = null; }
`;

/** The extension's files for a GNOME Shell major version. */
export function gnomeExtensionFiles(version) {
  const esm = version >= 45;
  const versions = esm ? ['45', '46', '47', '48', '49', '50'] : ['3.38', '40', '41', '42', '43', '44'];
  return {
    'metadata.json': `${JSON.stringify({ uuid: GNOME_UUID, name: 'NeuroClaw', description: "NeuroClaw's icon and menu in the top bar while NeuroClaw runs.", 'shell-version': versions, url: 'https://github.com/zach909/my-ai' }, null, 2)}\n`,
    'extension.js': esm ? ESM : LEGACY,
  };
}
