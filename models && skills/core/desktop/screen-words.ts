/**
 * The words on the screen, read from the programs themselves.
 *
 * The AI that writes the replies reads text and cannot see a picture, and this project takes no text-recognition code
 * from anybody. But every Linux desktop already has a way for a program to say what it is showing: the accessibility bus
 * (AT-SPI), which screen readers use. This asks each program for its windows, and each window for its buttons, labels
 * and text, over the project's own D-Bus client (dbus.ts). Nothing is installed and nothing is clicked.
 *
 * Limits, said plainly: a program that does not take part (many games, some terminals, a browser with accessibility off)
 * shows up without words. Password boxes are never read. The reading is cut off after a time and a number of items, so a
 * huge page cannot stall anything.
 */
import net from "node:net";
import { DBusConnection, Variant } from "./dbus.js";

export interface ScreenItem {
  role: string; text: string; x: number; y: number; width: number; height: number;
  /** Text can be written into it. */
  editable?: boolean;
  /** Where it lives on the accessibility bus, for pressItem() and writeItem(). */
  ref?: Ref;
}
export interface ScreenWindow { app: string; pid: number; title: string; active: boolean; items: ScreenItem[] }

type Ref = [bus: string, path: string];
const ACC = "org.a11y.atspi.Accessible";
const REGISTRY: Ref = ["org.a11y.atspi.Registry", "/org/a11y/atspi/accessible/root"];
const NULL_PATH = "/org/a11y/atspi/null";
const PASSWORD_ROLE = 40;
const ACTIVE = 1, EDITABLE = 7, SHOWING = 25;
const CALL_MS = 700;

export interface ReadOptions { maxItems?: number; ms?: number; /** Only these processes' windows. */ pids?: ReadonlySet<number>; /** The session bus to ask, when it is not this process's own. */ session?: string }

/** `unix:path=/run/x,guid=...` as something to connect to. */
export function socketOf(address: string): net.NetConnectOpts | null {
  for (const entry of address.split(";")) {
    const kv = Object.fromEntries((/^unix:(.*)$/.exec(entry)?.[1] ?? "").split(",").map(p => p.split("=") as [string, string]));
    if (kv.path) return { path: decodeURIComponent(kv.path) };
    if (kv.abstract) return { path: "\0" + decodeURIComponent(kv.abstract) };
  }
  return null;
}

async function accessibilityBus(sessionAddress?: string): Promise<DBusConnection> {
  const at = sessionAddress ? socketOf(sessionAddress) : undefined;
  if (at === null) throw new Error("That is not a session bus address.");
  const session = await DBusConnection.connect(at);
  let address: string;
  try {
    [address] = (await session.call("org.a11y.Bus", "/org/a11y/bus", "org.a11y.Bus", "GetAddress", "", [], 3000)) as [string];
  } finally {
    session.close();
  }
  const where = socketOf(address);
  if (!where) throw new Error("The desktop gave no accessibility bus to read from.");
  return DBusConnection.connect(where);
}

/**
 * Press a button (or whatever the thing's first action is) by asking the program itself. No mouse moves, so this works on
 * Wayland, where a program may not have a second mouse. A thing with no action, such as a text box, is given the focus.
 */
export async function pressItem(item: ScreenItem, session?: string): Promise<void> {
  if (!item.ref) throw new Error("That cannot be pressed.");
  const [name, path] = item.ref;
  const bus = await accessibilityBus(session);
  try {
    const did = item.editable ? [false] : await bus.call(name, path, "org.a11y.atspi.Action", "DoAction", "i", [0], 3000).catch(() => [false]);
    if (did[0] === true) return;
    const got = await bus.call(name, path, "org.a11y.atspi.Component", "GrabFocus", "", [], 3000).catch(() => [false]);
    if (got[0] !== true) throw new Error(`The program does not let "${item.text.slice(0, 60)}" be pressed this way.`);
  } finally { bus.close(); }
}

/** Write into a text box, at its cursor, by asking the program itself. */
export async function writeItem(item: ScreenItem, text: string, session?: string): Promise<void> {
  if (!item.ref || !item.editable) throw new Error("That is not something to write in.");
  const [name, path] = item.ref;
  const bus = await accessibilityBus(session);
  try {
    const [v] = await bus.call(name, path, "org.freedesktop.DBus.Properties", "Get", "ss", ["org.a11y.atspi.Text", "CaretOffset"], 3000).catch(() => [0]);
    const caret = Math.max(0, Number(v instanceof Variant ? v.value : v) || 0);
    const [ok] = await bus.call(name, path, "org.a11y.atspi.EditableText", "InsertText", "isi", [caret, text, Buffer.byteLength(text)], 3000);
    if (ok !== true) throw new Error("The program did not take the text.");
  } finally { bus.close(); }
}

/** Every window that is showing, with what it says. Throws when the desktop has no accessibility bus. */
export async function readScreenWords(opts: ReadOptions = {}): Promise<ScreenWindow[]> {
  const until = Date.now() + (opts.ms ?? 1500);
  const maxItems = opts.maxItems ?? 400;
  const bus = await accessibilityBus(opts.session);

  const call = (ref: Ref, iface: string, member: string, sig = "", body: unknown[] = []) => bus.call(ref[0], ref[1], iface, member, sig, body, CALL_MS);
  const quiet = async <T>(p: Promise<T>, otherwise: T): Promise<T> => p.catch(() => otherwise);
  const nameOf = async (ref: Ref) => {
    const [v] = await quiet(call(ref, "org.freedesktop.DBus.Properties", "Get", "ss", [ACC, "Name"]), [""]);
    return String(v instanceof Variant ? v.value : v ?? "").trim();
  };
  const children = async (ref: Ref) => ((await quiet(call(ref, ACC, "GetChildren"), [[]]))[0] as Ref[]).filter(c => c[1] !== NULL_PATH);
  const states = async (ref: Ref) => {
    const bits = ((await quiet(call(ref, ACC, "GetState"), [[0, 0]]))[0] as number[]);
    return (n: number) => ((bits[n >> 5] ?? 0) >>> (n & 31) & 1) === 1;
  };

  const readWindow = async (top: Ref): Promise<ScreenItem[]> => {
    const items: ScreenItem[] = [];
    const visit = async (ref: Ref, depth: number): Promise<void> => {
      if (items.length >= maxItems || depth > 40 || Date.now() > until) return;
      const [is, [roleNo], [role], name] = await Promise.all([
        states(ref), quiet(call(ref, ACC, "GetRole"), [0]), quiet(call(ref, ACC, "GetRoleName"), [""]), nameOf(ref),
      ]);
      if (!is(SHOWING)) return; // hidden, and everything in it too
      const secret = roleNo === PASSWORD_ROLE || /password/i.test(String(role));
      const said = secret ? "" : String((await quiet(call(ref, "org.a11y.atspi.Text", "GetText", "ii", [0, 2000]), [""]))[0] ?? "");
      // U+FFFC stands for a child placed inside the text; the child speaks for itself.
      const text = (said.replace(/\ufffc/g, " ").trim() || (secret ? "(password, not read)" : name)).replace(/[^\S\n]+/g, " ");
      const kids = secret ? [] : await children(ref);
      const editable = is(EDITABLE) && !secret;
      if ((text || editable) && depth > 0) {
        const [box] = await quiet(call(ref, "org.a11y.atspi.Component", "GetExtents", "u", [0]), [[0, 0, 0, 0]]);
        const [x, y, width, height] = box as number[];
        items.push({ role: String(role), text: text || name, x, y, width, height, ref, ...(editable ? { editable } : {}) });
      }
      for (const kid of kids.slice(0, 300)) await visit(kid, depth + 1);
    };
    await visit(top, 0);
    // A label inside a button repeats the button's own words: keep the first.
    return items.filter((it, i) => i === 0 || it.text !== items[i - 1].text);
  };

  try {
    const out: ScreenWindow[] = [];
    for (const app of await children(REGISTRY)) {
      if (Date.now() > until) break;
      const [[pid], name] = await Promise.all([
        quiet(bus.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "GetConnectionUnixProcessID", "s", [app[0]], CALL_MS), [0]),
        nameOf(app),
      ]);
      if (opts.pids && !opts.pids.has(Number(pid))) continue;
      for (const top of await children(app)) {
        const [is, title] = await Promise.all([states(top), nameOf(top)]);
        if (!is(SHOWING) || Date.now() > until) continue;
        out.push({ app: name, pid: Number(pid), title, active: is(ACTIVE), items: await readWindow(top) });
      }
    }
    return out;
  } finally {
    bus.close();
  }
}
