/**
 * The two NeuroClaw keyboard shortcuts (Ctrl+Alt+N opens the assistant, Ctrl+Alt+Space pops up the small
 * LED-pill window) on whatever Linux desktop this is.
 *
 * There is no one standard place for a global shortcut on Linux: every desktop keeps its own, and on Wayland a
 * program cannot grab a key for itself. So each desktop family is written through its own settings tool or
 * config file, and only NeuroClaw's own entry is ever touched:
 *
 *   gnome     GNOME, Ubuntu, Budgie, Pop, Unity: gsettings custom-keybindings (see applyGnomeShortcut in ai-os.ts)
 *   cinnamon  gsettings org.cinnamon.desktop.keybindings custom-list
 *   mate      gsettings org.mate.control-center.keybinding (a relocatable schema, one path per shortcut)
 *   xfce      xfconf-query, channel xfce4-keyboard-shortcuts, /commands/custom/<key>
 *   kde       kglobalshortcutsrc [services][<app>.desktop] _launch, through kwriteconfig6/5, plus the .desktop file
 *             the shortcut launches (KDE binds shortcuts to applications, not commands)
 *   sway, i3  a marked block of bindsym lines in the person's own config file, then a reload
 *   hyprland  a marked block of bind lines in hyprland.conf (Hyprland reloads it by itself)
 *
 * Anything else gets a step that says which command to bind by hand. Nothing here throws: failures are steps.
 */
import path from 'node:path';
import type { AiOsIo, StepResult, RunResult } from './ai-os.js';

export type ShortcutDesktop = 'gnome' | 'cinnamon' | 'mate' | 'xfce' | 'kde' | 'sway' | 'i3' | 'hyprland' | 'other';

export const SHORTCUT_DESKTOPS: ShortcutDesktop[] = ['gnome', 'cinnamon', 'mate', 'xfce', 'kde', 'sway', 'i3', 'hyprland'];

/** Which desktop's shortcut settings to write, from the session's own description of itself. */
export function shortcutDesktop(env: NodeJS.ProcessEnv): ShortcutDesktop {
  const names = [env.XDG_CURRENT_DESKTOP, env.XDG_SESSION_DESKTOP, env.DESKTOP_SESSION]
    .flatMap((v) => String(v ?? '').split(':')).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const has = (...xs: string[]) => names.some((n) => xs.includes(n));
  if (env.HYPRLAND_INSTANCE_SIGNATURE || has('hyprland')) return 'hyprland';
  if (env.SWAYSOCK || has('sway')) return 'sway';
  if (env.I3SOCK || has('i3')) return 'i3';
  if (has('kde', 'plasma', 'plasmawayland', 'plasmax11')) return 'kde';
  if (has('x-cinnamon', 'cinnamon')) return 'cinnamon';
  if (has('mate')) return 'mate';
  if (has('xfce', 'xubuntu')) return 'xfce';
  if (has('gnome', 'ubuntu', 'budgie', 'budgie-desktop', 'pop', 'unity', 'gnome-classic', 'gnome-flashback')) return 'gnome';
  return 'other';
}

export const DESKTOP_LABEL: Record<ShortcutDesktop, string> = {
  gnome: 'GNOME', cinnamon: 'Cinnamon', mate: 'MATE', xfce: 'Xfce', kde: 'KDE Plasma', sway: 'sway', i3: 'i3', hyprland: 'Hyprland', other: 'this desktop',
};

/** One of NeuroClaw's shortcuts, described once and written in each desktop's own notation. */
export interface DesktopShortcut {
  /** 'assistant' (Ctrl+Alt+N) or 'popup' (Ctrl+Alt+Space). Used in every file and key name, so it is only ever ours. */
  id: 'assistant' | 'popup';
  name: string;
  /** A shell command line. */
  command: string;
  /** The key pressed with Ctrl+Alt. */
  key: 'n' | 'space';
  /** Where config files live for this person. */
  configHome: string;
  dataHome: string;
}

const KEY_LABEL = { n: 'N', space: 'Space' } as const;
export const humanBinding = (key: DesktopShortcut['key']): string => `Ctrl+Alt+${KEY_LABEL[key]}`;
/** GNOME, Cinnamon, MATE and Xfce all use GTK's accelerator notation. */
export const gtkBinding = (key: DesktopShortcut['key']): string => `<Primary><Alt>${key}`;

const gv = (s: string): string => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const detailOf = (r: RunResult): string => (r.stderr || r.stdout).trim().split('\n').slice(-2).join(' ').slice(0, 300);

function runner(io: AiOsIo) {
  return (file: string, args: string[]): RunResult => {
    try { return io.run(file, args); } catch (err) { return { status: null, stdout: '', stderr: (err as Error).message }; }
  };
}

function stepper(io: AiOsIo, steps: StepResult[]) {
  const run = runner(io);
  return (what: string, file: string, args: string[]): boolean => {
    const r = run(file, args);
    const ok = r.status === 0;
    steps.push({ step: what, ok, detail: ok ? undefined : detailOf(r) || `exit ${r.status}` });
    return ok;
  };
}

const label = (sc: DesktopShortcut, on: boolean) => `${on ? 'Add' : 'Remove'} the keyboard shortcut (${sc.name}, ${humanBinding(sc.key)})`;

/* ---------- Cinnamon ---------- */

const CINNAMON_KEYS = 'org.cinnamon.desktop.keybindings';
const cinnamonPath = (sc: DesktopShortcut) => `/org/cinnamon/desktop/keybindings/custom-keybindings/neuroclaw-${sc.id}/`;
/** Cinnamon names its entries in custom-list by the last path element. */
const cinnamonEntry = (sc: DesktopShortcut) => `neuroclaw-${sc.id}`;

function parseList(out: string): string[] | null {
  const t = out.trim();
  if (t === '@as []' || t === '[]') return [];
  const m = /^\[((?:'[^'\\]*')(?:,\s*'[^'\\]*')*)\]$/.exec(t);
  return m ? [...m[1].matchAll(/'([^'\\]*)'/g)].map((x) => x[1]) : null;
}

function applyCinnamon(sc: DesktopShortcut, io: AiOsIo, on: boolean): StepResult[] {
  const run = runner(io);
  const got = run('gsettings', ['get', CINNAMON_KEYS, 'custom-list']);
  if (got.status !== 0) return on ? [{ step: label(sc, on), ok: true, detail: 'skipped: this session has no usable Cinnamon settings' }] : [];
  const list = parseList(got.stdout);
  if (list === null) return [{ step: label(sc, on), ok: true, detail: 'skipped: your shortcut list is in a format this did not expect, so it was left alone' }];
  const entry = cinnamonEntry(sc);
  const has = list.includes(entry);
  if (!on && !has) return [];
  const steps: StepResult[] = [];
  const attempt = stepper(io, steps);
  const schema = `${CINNAMON_KEYS}.custom-keybinding:${cinnamonPath(sc)}`;
  if (on) {
    const wrote = attempt(`${label(sc, on)}: name`, 'gsettings', ['set', schema, 'name', gv(sc.name)])
      && attempt(`${label(sc, on)}: command`, 'gsettings', ['set', schema, 'command', gv(sc.command)])
      && attempt(`${label(sc, on)}: key`, 'gsettings', ['set', schema, 'binding', `[${gv(gtkBinding(sc.key))}]`]);
    if (wrote && !has) attempt(`${label(sc, on)}: list`, 'gsettings', ['set', CINNAMON_KEYS, 'custom-list', `[${[...list, entry].map(gv).join(', ')}]`]);
  } else {
    const rest = list.filter((x) => x !== entry);
    attempt(label(sc, on), 'gsettings', ['set', CINNAMON_KEYS, 'custom-list', rest.length ? `[${rest.map(gv).join(', ')}]` : '@as []']);
    for (const k of ['name', 'command', 'binding']) run('gsettings', ['reset', schema, k]);
  }
  return steps;
}

/* ---------- MATE ---------- */

const MATE_SCHEMA = 'org.mate.control-center.keybinding';
const matePath = (sc: DesktopShortcut) => `/org/mate/desktop/keybindings/neuroclaw-${sc.id}/`;

function applyMate(sc: DesktopShortcut, io: AiOsIo, on: boolean): StepResult[] {
  const run = runner(io);
  const schema = `${MATE_SCHEMA}:${matePath(sc)}`;
  const got = run('gsettings', ['get', schema, 'action']);
  if (got.status !== 0) return on ? [{ step: label(sc, on), ok: true, detail: 'skipped: this session has no usable MATE settings' }] : [];
  const steps: StepResult[] = [];
  const attempt = stepper(io, steps);
  if (on) {
    attempt(`${label(sc, on)}: name`, 'gsettings', ['set', schema, 'name', gv(sc.name)])
      && attempt(`${label(sc, on)}: command`, 'gsettings', ['set', schema, 'action', gv(sc.command)])
      && attempt(`${label(sc, on)}: key`, 'gsettings', ['set', schema, 'binding', gv(gtkBinding(sc.key))]);
  } else {
    // MATE reads every folder under /org/mate/desktop/keybindings/; an entry with nothing set does nothing.
    if (/^''\s*$/.test(got.stdout.trim()) || got.stdout.trim() === '') return [];
    for (const k of ['name', 'action', 'binding']) attempt(`${label(sc, on)}: ${k}`, 'gsettings', ['reset', schema, k]);
  }
  return steps;
}

/* ---------- Xfce ---------- */

const XFCE_CHANNEL = 'xfce4-keyboard-shortcuts';
const xfceProp = (sc: DesktopShortcut) => `/commands/custom/${gtkBinding(sc.key)}`;

/** On removal, an Xfce key is only taken back if it still runs one of ours. */
const looksOurs = (value: string, sc: DesktopShortcut) =>
  (sc.command && value.trim() === sc.command) || (sc.id === 'popup' ? /scripts\/popup\.mjs'?$/.test(value.trim()) : /desktop-launcher\.mjs'?$|127\.0\.0\.1:7861\/?'?$/.test(value.trim()));

function applyXfce(sc: DesktopShortcut, io: AiOsIo, on: boolean): StepResult[] {
  const run = runner(io);
  const prop = xfceProp(sc);
  if (run('xfconf-query', ['--version']).status !== 0) {
    return on ? [{ step: label(sc, on), ok: true, detail: 'skipped: this session has no usable Xfce settings (xfconf-query)' }] : [];
  }
  // A non-zero answer here just means the key is not set yet.
  const got = run('xfconf-query', ['-c', XFCE_CHANNEL, '-p', prop]);
  const steps: StepResult[] = [];
  const attempt = stepper(io, steps);
  if (on) {
    if (got.status === 0 && got.stdout.trim() && !looksOurs(got.stdout, sc)) {
      return [{ step: label(sc, on), ok: true, detail: `skipped: ${humanBinding(sc.key)} already runs something else in Xfce, so it was left alone` }];
    }
    attempt(label(sc, on), 'xfconf-query', ['-c', XFCE_CHANNEL, '-p', prop, '-n', '-t', 'string', '-s', sc.command]);
  } else {
    if (got.status !== 0 || !looksOurs(got.stdout, sc)) return [];
    attempt(label(sc, on), 'xfconf-query', ['-c', XFCE_CHANNEL, '-p', prop, '-r']);
  }
  return steps;
}

/* ---------- KDE Plasma ---------- */

/** The application a KDE shortcut launches: the menu entry for the assistant, a hidden entry for the popup. */
export const kdeDesktopFile = (sc: DesktopShortcut) => path.posix.join(sc.dataHome, 'applications', sc.id === 'assistant' ? 'neuroclaw-assistant.desktop' : 'neuroclaw-popup.desktop');
const kdeKey = (key: DesktopShortcut['key']) => `Ctrl+Alt+${KEY_LABEL[key]}`;

function kwriteconfig(io: AiOsIo): string | null {
  const run = runner(io);
  for (const tool of ['kwriteconfig6', 'kwriteconfig5']) {
    const r = run(tool, ['--help']);
    if (r.status === 0) return tool;
  }
  return null;
}

function applyKde(sc: DesktopShortcut, io: AiOsIo, on: boolean): StepResult[] {
  const tool = kwriteconfig(io);
  const file = kdeDesktopFile(sc);
  const service = path.posix.basename(file);
  const steps: StepResult[] = [];
  if (!tool) {
    if (!on && sc.id === 'popup') { try { io.removeFile(file); } catch { /* best effort */ } }
    return on ? [{ step: label(sc, on), ok: true, detail: 'skipped: this session has no kwriteconfig6/kwriteconfig5 to set a Plasma shortcut with' }] : [];
  }
  const attempt = stepper(io, steps);
  const args = ['--file', 'kglobalshortcutsrc', '--group', 'services', '--group', service, '--key', '_launch'];
  if (on) {
    if (sc.id === 'popup') {
      try {
        io.writeFile(file, ['[Desktop Entry]', 'Type=Application', `Name=${sc.name}`, `Exec=${sc.command}`, 'Terminal=false', 'NoDisplay=true', `X-KDE-Shortcuts=${kdeKey(sc.key)}`, ''].join('\n'), 0o644);
      } catch (err) {
        return [{ step: label(sc, on), ok: false, detail: (err as Error).message }];
      }
    }
    if (attempt(label(sc, on), tool, [...args, kdeKey(sc.key)])) {
      steps[steps.length - 1].detail = 'Plasma picks it up at your next sign-in';
    }
  } else {
    attempt(label(sc, on), tool, [...args, '--delete']);
    if (sc.id === 'popup') { try { io.removeFile(file); } catch { /* best effort */ } }
  }
  return steps;
}

/* ---------- sway, i3, Hyprland: a marked block in the person's own config ---------- */

const BEGIN = (sc: DesktopShortcut) => `# >>> neuroclaw ${sc.id} shortcut (added by NeuroClaw AI OS mode; removed when it is turned off) >>>`;
const END = (sc: DesktopShortcut) => `# <<< neuroclaw ${sc.id} shortcut <<<`;

export function tilingConfigFiles(desktop: 'sway' | 'i3' | 'hyprland', configHome: string, home: string): string[] {
  const P = path.posix;
  if (desktop === 'sway') return [P.join(configHome, 'sway', 'config'), P.join(home, '.sway', 'config')];
  if (desktop === 'i3') return [P.join(configHome, 'i3', 'config'), P.join(home, '.i3', 'config')];
  return [P.join(configHome, 'hypr', 'hyprland.conf')];
}

function tilingLine(desktop: 'sway' | 'i3' | 'hyprland', sc: DesktopShortcut): string {
  if (desktop === 'hyprland') return `bind = CTRL ALT, ${sc.key === 'space' ? 'space' : 'N'}, exec, ${sc.command}`;
  return `bindsym Ctrl+Mod1+${sc.key} exec ${sc.command}`;
}

/** Remove our marked block (and only it) from a config's text. */
export function stripBlock(text: string, sc: DesktopShortcut): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let skipping = false;
  for (const l of lines) {
    if (l === BEGIN(sc)) { skipping = true; continue; }
    if (skipping && l === END(sc)) { skipping = false; continue; }
    if (!skipping) out.push(l);
  }
  return skipping ? text : out.join('\n'); // an unterminated block is not ours to guess about: leave the file alone
}

function applyTiling(desktop: 'sway' | 'i3' | 'hyprland', sc: DesktopShortcut, io: AiOsIo, on: boolean, home: string): StepResult[] {
  const file = tilingConfigFiles(desktop, sc.configHome, home).find((f) => io.exists(f));
  if (!file || !io.readFile) {
    return on ? [{ step: label(sc, on), ok: true, detail: `skipped: no ${DESKTOP_LABEL[desktop]} config file of your own to add it to; add "${tilingLine(desktop, sc)}" to yours` }] : [];
  }
  let text: string | null;
  try { text = io.readFile(file); } catch { text = null; }
  if (text === null) return on ? [{ step: label(sc, on), ok: false, detail: `could not read ${file}` }] : [];
  const without = stripBlock(text, sc);
  const next = on ? `${without.replace(/\n*$/, '\n')}\n${BEGIN(sc)}\n${tilingLine(desktop, sc)}\n${END(sc)}\n` : without;
  if (next === text) return [];
  try {
    io.writeFile(file, next);
  } catch (err) {
    return [{ step: label(sc, on), ok: false, detail: (err as Error).message }];
  }
  const steps: StepResult[] = [{ step: `${label(sc, on)} in ${file}`, ok: true }];
  // Pick up the change now where the compositor can be asked; Hyprland watches its config by itself.
  if (desktop !== 'hyprland') runner(io)(desktop === 'sway' ? 'swaymsg' : 'i3-msg', ['reload']);
  return steps;
}

/* ---------- one entry point ---------- */

/**
 * Add (on) or remove (off) one NeuroClaw shortcut on `desktop`. GNOME is handled by the caller's
 * applyGnomeShortcut (kept where it was, with its own tests); every other family is here.
 */
export function applyDesktopShortcut(desktop: Exclude<ShortcutDesktop, 'gnome'>, sc: DesktopShortcut, io: AiOsIo, on: boolean, home: string): StepResult[] {
  switch (desktop) {
    case 'cinnamon': return applyCinnamon(sc, io, on);
    case 'mate': return applyMate(sc, io, on);
    case 'xfce': return applyXfce(sc, io, on);
    case 'kde': return applyKde(sc, io, on);
    case 'sway': case 'i3': case 'hyprland': return applyTiling(desktop, sc, io, on, home);
    default:
      return on ? [{ step: label(sc, on), ok: true, detail: `skipped: ${DESKTOP_LABEL[desktop]} has no shortcut settings this knows how to write; bind ${humanBinding(sc.key)} to: ${sc.command}` }] : [];
  }
}
