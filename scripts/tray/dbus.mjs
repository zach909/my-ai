/**
 * dbus.mjs -- a small D-Bus client on Node built-ins only (no libdbus, no npm package), enough for the menu bar icon:
 * connect to the session bus, call methods, answer method calls on exported objects, send and receive signals.
 *
 * The wire format is the one in the D-Bus specification (dbus.freedesktop.org/doc/dbus-specification.html):
 * little-endian messages, every value aligned to its own size from the start of the message, a header of
 * (yyyyuua(yv)) padded to 8, then the body. Authentication is SASL EXTERNAL with our uid, which is what every
 * session bus accepts from a process of the same user. Unix file descriptors are not supported (nothing here needs them).
 *
 * Values: numbers for y n q i u d (and BigInt or number for x t), booleans for b, strings for s o g, arrays for a.,
 * arrays for structs, Maps or plain objects for a{..}, and Variant instances (or [signature, value] via variant()) for v.
 */
import net from 'node:net';
import { EventEmitter } from 'node:events';

export class Variant {
  constructor(signature, value) { this.signature = signature; this.value = value; }
}
export const variant = (signature, value) => new Variant(signature, value);

const ALIGN = { y: 1, b: 4, n: 2, q: 2, i: 4, u: 4, x: 8, t: 8, d: 8, s: 4, o: 4, g: 1, a: 4, '(': 8, '{': 8, v: 1, h: 4 };

/** Split a signature into its complete types: "a{sv}i(ii)" -> ["a{sv}", "i", "(ii)"]. */
export function splitSignature(sig) {
  const out = [];
  let i = 0;
  while (i < sig.length) { const end = typeEnd(sig, i); out.push(sig.slice(i, end)); i = end; }
  return out;
}
function typeEnd(sig, i) {
  const c = sig[i];
  if (c === 'a') return typeEnd(sig, i + 1);
  if (c === '(' || c === '{') {
    const close = c === '(' ? ')' : '}';
    let j = i + 1;
    while (sig[j] !== close) { if (j >= sig.length) throw new Error(`bad signature ${sig}`); j = typeEnd(sig, j); }
    return j + 1;
  }
  if (!(c in ALIGN)) throw new Error(`bad signature ${sig} at ${i}`);
  return i + 1;
}

/** Writes values into a growing buffer; offsets count from the start of the message, so alignment is right. */
class Writer {
  constructor(base = 0) { this.buf = Buffer.alloc(256); this.len = 0; this.base = base; }
  ensure(n) { if (this.len + n > this.buf.length) { const b = Buffer.alloc(Math.max(this.buf.length * 2, this.len + n)); this.buf.copy(b, 0, 0, this.len); this.buf = b; } }
  pad(n) { const at = (this.base + this.len) % n; if (at) { const k = n - at; this.ensure(k); this.buf.fill(0, this.len, this.len + k); this.len += k; } }
  u8(v) { this.ensure(1); this.buf.writeUInt8(v & 0xff, this.len); this.len += 1; }
  u32(v) { this.pad(4); this.ensure(4); this.buf.writeUInt32LE(v >>> 0, this.len); this.len += 4; }
  raw(b) { this.ensure(b.length); b.copy(this.buf, this.len); this.len += b.length; }
  write(type, v) {
    const c = type[0];
    switch (c) {
      case 'y': this.u8(Number(v)); return;
      case 'b': this.u32(v ? 1 : 0); return;
      case 'n': this.pad(2); this.ensure(2); this.buf.writeInt16LE(Number(v), this.len); this.len += 2; return;
      case 'q': this.pad(2); this.ensure(2); this.buf.writeUInt16LE(Number(v), this.len); this.len += 2; return;
      case 'i': this.pad(4); this.ensure(4); this.buf.writeInt32LE(Number(v) | 0, this.len); this.len += 4; return;
      case 'u': case 'h': this.u32(Number(v)); return;
      case 'x': this.pad(8); this.ensure(8); this.buf.writeBigInt64LE(BigInt(v), this.len); this.len += 8; return;
      case 't': this.pad(8); this.ensure(8); this.buf.writeBigUInt64LE(BigInt(v), this.len); this.len += 8; return;
      case 'd': this.pad(8); this.ensure(8); this.buf.writeDoubleLE(Number(v), this.len); this.len += 8; return;
      case 's': case 'o': { const b = Buffer.from(String(v), 'utf8'); this.u32(b.length); this.raw(b); this.u8(0); return; }
      case 'g': { const b = Buffer.from(String(v), 'ascii'); this.u8(b.length); this.raw(b); this.u8(0); return; }
      case 'v': {
        const vv = v instanceof Variant ? v : Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' ? new Variant(v[0], v[1]) : null;
        if (!vv) throw new Error('a variant needs variant(signature, value)');
        this.write('g', vv.signature); this.write(vv.signature, vv.value); return;
      }
      case '(': {
        this.pad(8);
        const parts = splitSignature(type.slice(1, -1));
        parts.forEach((t, k) => this.write(t, v[k]));
        return;
      }
      case 'a': {
        const elem = type.slice(1);
        this.u32(0);
        const lenAt = this.len - 4;
        this.pad(ALIGN[elem[0]]); // padding before the first element is not counted in the length
        const start = this.len;
        if (elem[0] === '{') {
          const [kt, vt] = splitSignature(elem.slice(1, -1));
          const entries = v instanceof Map ? [...v.entries()] : Object.entries(v ?? {});
          for (const [k, val] of entries) { this.pad(8); this.write(kt, k); this.write(vt, val); }
        } else for (const item of v ?? []) this.write(elem, item);
        this.buf.writeUInt32LE(this.len - start, lenAt);
        return;
      }
      default: throw new Error(`cannot write type ${type}`);
    }
  }
  bytes() { return this.buf.subarray(0, this.len); }
}

/** Reads values; `base` is the offset of buf[0] in the message (alignment counts from the message start). */
class Reader {
  constructor(buf, pos = 0) { this.buf = buf; this.pos = pos; }
  pad(n) { const at = this.pos % n; if (at) this.pos += n - at; }
  read(type) {
    const b = this.buf;
    const c = type[0];
    switch (c) {
      case 'y': return b.readUInt8(this.pos++);
      case 'b': this.pad(4); this.pos += 4; return b.readUInt32LE(this.pos - 4) !== 0;
      case 'n': this.pad(2); this.pos += 2; return b.readInt16LE(this.pos - 2);
      case 'q': this.pad(2); this.pos += 2; return b.readUInt16LE(this.pos - 2);
      case 'i': this.pad(4); this.pos += 4; return b.readInt32LE(this.pos - 4);
      case 'u': case 'h': this.pad(4); this.pos += 4; return b.readUInt32LE(this.pos - 4);
      case 'x': this.pad(8); this.pos += 8; return b.readBigInt64LE(this.pos - 8);
      case 't': this.pad(8); this.pos += 8; return b.readBigUInt64LE(this.pos - 8);
      case 'd': this.pad(8); this.pos += 8; return b.readDoubleLE(this.pos - 8);
      case 's': case 'o': { const n = this.read('u'); const s = b.toString('utf8', this.pos, this.pos + n); this.pos += n + 1; return s; }
      case 'g': { const n = b.readUInt8(this.pos++); const s = b.toString('ascii', this.pos, this.pos + n); this.pos += n + 1; return s; }
      case 'v': { const sig = this.read('g'); return new Variant(sig, this.read(sig)); }
      case '(': { this.pad(8); return splitSignature(type.slice(1, -1)).map((t) => this.read(t)); }
      case 'a': {
        const n = this.read('u');
        const elem = type.slice(1);
        this.pad(ALIGN[elem[0]]);
        const end = this.pos + n;
        if (end > b.length) throw new Error('array runs past the message');
        if (elem[0] === '{') {
          const [kt, vt] = splitSignature(elem.slice(1, -1));
          const m = new Map();
          while (this.pos < end) { this.pad(8); const k = this.read(kt); m.set(k, this.read(vt)); }
          return m;
        }
        const out = [];
        while (this.pos < end) out.push(this.read(elem));
        return out;
      }
      default: throw new Error(`cannot read type ${type}`);
    }
  }
}

export const TYPE = { CALL: 1, RETURN: 2, ERROR: 3, SIGNAL: 4 };
const FIELD = { path: [1, 'o'], interface: [2, 's'], member: [3, 's'], errorName: [4, 's'], replySerial: [5, 'u'], destination: [6, 's'], sender: [7, 's'], signature: [8, 'g'] };
const FIELD_BY_CODE = Object.fromEntries(Object.entries(FIELD).map(([k, [code]]) => [code, k]));

/** One message as bytes. `body` is an array of values matching `signature`. */
export function encodeMessage(m) {
  const sig = m.signature ?? '';
  const body = new Writer(0); // the body starts 8-aligned, so offsets inside it align the same way
  splitSignature(sig).forEach((t, k) => body.write(t, m.body?.[k]));
  const fields = [];
  for (const [name, [code, t]] of Object.entries(FIELD)) {
    const v = name === 'signature' ? (sig || undefined) : m[name];
    if (v !== undefined && v !== null) fields.push([code, new Variant(t, v)]);
  }
  const head = new Writer(0);
  head.u8(0x6c); head.u8(m.type); head.u8(m.flags ?? 0); head.u8(1);
  head.u32(body.len); head.u32(m.serial);
  head.write('a(yv)', fields);
  head.pad(8);
  return Buffer.concat([head.bytes(), body.bytes()]);
}

/** Length of the first whole message in `buf`, or 0 if more bytes are needed. */
export function messageLength(buf) {
  if (buf.length < 16) return 0;
  if (buf[0] !== 0x6c) throw new Error('only little-endian D-Bus messages are supported');
  const bodyLen = buf.readUInt32LE(4);
  const fieldsLen = buf.readUInt32LE(12);
  const headerLen = 16 + fieldsLen + ((8 - ((16 + fieldsLen) % 8)) % 8);
  const total = headerLen + bodyLen;
  return buf.length >= total ? total : 0;
}

export function decodeMessage(buf) {
  const r = new Reader(buf, 0);
  r.pos = 1;
  const type = r.read('y'); const flags = r.read('y'); r.read('y');
  const bodyLen = r.read('u'); const serial = r.read('u');
  const fields = r.read('a(yv)');
  const m = { type, flags, serial };
  for (const [code, v] of fields) { const name = FIELD_BY_CODE[code]; if (name) m[name] = v.value; }
  r.pad(8);
  const bodyStart = r.pos;
  m.body = [];
  if (m.signature) {
    const br = new Reader(buf.subarray(bodyStart, bodyStart + bodyLen), 0);
    for (const t of splitSignature(m.signature)) m.body.push(br.read(t));
  }
  return m;
}

/** Where the session bus is: the first unix: address in DBUS_SESSION_BUS_ADDRESS, or $XDG_RUNTIME_DIR/bus. */
export function sessionBusPath(env = process.env) {
  for (const addr of String(env.DBUS_SESSION_BUS_ADDRESS || '').split(';')) {
    if (!addr.startsWith('unix:')) continue;
    const kv = Object.fromEntries(addr.slice(5).split(',').map((p) => { const i = p.indexOf('='); return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))]; }));
    if (kv.path) return kv.path;
    if (kv.abstract) return `\0${kv.abstract}`;
  }
  if (env.XDG_RUNTIME_DIR) return `${env.XDG_RUNTIME_DIR}/bus`;
  return null;
}

export class DBusError extends Error {
  constructor(name, message) { super(message || name); this.name = name; }
}

/**
 * A connection to the session bus. `exported` maps an object path to { interface: { method(args, msg) -> [sig, values] } }.
 * Emits 'signal' (message) and 'close'.
 */
export class Bus extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket; this.serial = 1; this.pending = new Map(); this.handlers = new Map(); this.rest = Buffer.alloc(0); this.name = null;
    socket.on('data', (d) => this.onData(d));
    socket.on('close', () => { for (const p of this.pending.values()) p.reject(new Error('the bus connection closed')); this.pending.clear(); this.emit('close'); });
    socket.on('error', () => { /* 'close' follows */ });
  }

  static connect(path = sessionBusPath(), { timeoutMs = 4000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!path) { reject(new Error('no session bus (DBUS_SESSION_BUS_ADDRESS is not set)')); return; }
      const sock = net.createConnection(path);
      const timer = setTimeout(() => { sock.destroy(); reject(new Error('the session bus did not answer')); }, timeoutMs);
      let got = '';
      const fail = (e) => { clearTimeout(timer); sock.destroy(); reject(e); };
      sock.once('error', fail);
      sock.once('connect', () => {
        const uid = String(typeof process.getuid === 'function' ? process.getuid() : 0);
        sock.write(Buffer.concat([Buffer.from([0]), Buffer.from(`AUTH EXTERNAL ${Buffer.from(uid).toString('hex')}\r\n`)]));
      });
      const onAuth = (d) => {
        got += d.toString('latin1');
        if (!got.includes('\r\n')) return;
        sock.off('data', onAuth);
        if (!got.startsWith('OK ')) { fail(new Error(`the session bus refused us: ${got.trim()}`)); return; }
        sock.write('BEGIN\r\n');
        clearTimeout(timer);
        sock.off('error', fail);
        const bus = new Bus(sock);
        bus.call({ destination: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', interface: 'org.freedesktop.DBus', member: 'Hello' })
          .then(([name]) => { bus.name = name; resolve(bus); }, reject);
      };
      sock.on('data', onAuth);
    });
  }

  onData(d) {
    this.rest = this.rest.length ? Buffer.concat([this.rest, d]) : d;
    for (;;) {
      let n;
      try { n = messageLength(this.rest); } catch { this.socket.destroy(); return; }
      if (!n) return;
      const raw = this.rest.subarray(0, n);
      this.rest = this.rest.subarray(n);
      let m;
      try { m = decodeMessage(raw); } catch { continue; }
      this.dispatch(m);
    }
  }

  dispatch(m) {
    if (m.type === TYPE.RETURN || m.type === TYPE.ERROR) {
      const p = this.pending.get(m.replySerial);
      if (!p) return;
      this.pending.delete(m.replySerial);
      if (m.type === TYPE.RETURN) p.resolve(m.body);
      else p.reject(new DBusError(m.errorName, typeof m.body[0] === 'string' ? m.body[0] : m.errorName));
      return;
    }
    if (m.type === TYPE.SIGNAL) { this.emit('signal', m); return; }
    if (m.type === TYPE.CALL) this.answer(m);
  }

  async answer(m) {
    const noReply = (m.flags & 1) !== 0;
    const reply = (fields) => { if (!noReply && !this.socket.destroyed) this.socket.write(encodeMessage({ serial: this.serial++, replySerial: m.serial, destination: m.sender, ...fields })); };
    const obj = this.handlers.get(m.path);
    if (m.interface === 'org.freedesktop.DBus.Peer') {
      if (m.member === 'Ping') return reply({ type: TYPE.RETURN });
      if (m.member === 'GetMachineId') return reply({ type: TYPE.RETURN, signature: 's', body: ['0'.repeat(32)] });
    }
    let fn = null;
    if (obj) {
      if (m.interface) fn = obj[m.interface]?.[m.member] ?? null;
      else for (const iface of Object.values(obj)) if (typeof iface[m.member] === 'function') { fn = iface[m.member]; break; }
    }
    if (!fn) {
      if (m.interface === 'org.freedesktop.DBus.Introspectable' && m.member === 'Introspect') return reply({ type: TYPE.RETURN, signature: 's', body: [this.introspect(m.path)] });
      return reply({ type: TYPE.ERROR, errorName: obj ? 'org.freedesktop.DBus.Error.UnknownMethod' : 'org.freedesktop.DBus.Error.UnknownObject', signature: 's', body: [`no ${m.interface ?? ''}.${m.member} on ${m.path}`] });
    }
    try {
      const out = await fn.call(obj, m.body, m);
      const [signature, body] = out ?? ['', []];
      reply({ type: TYPE.RETURN, signature, body });
    } catch (e) {
      reply({ type: TYPE.ERROR, errorName: e instanceof DBusError ? e.name : 'org.freedesktop.DBus.Error.Failed', signature: 's', body: [String(e.message || e)] });
    }
  }

  /** Children of `path` (enough for tools such as busctl and d-feet to find the objects). */
  introspect(path) {
    const kids = new Set();
    const prefix = path === '/' ? '/' : `${path}/`;
    for (const p of this.handlers.keys()) if (p.startsWith(prefix)) kids.add(p.slice(prefix.length).split('/')[0]);
    const obj = this.handlers.get(path);
    const ifaces = obj?.__xml ?? '';
    return `<!DOCTYPE node PUBLIC "-//freedesktop//DTD D-BUS Object Introspection 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/introspect.dtd">\n<node>${ifaces}${[...kids].map((k) => `<node name="${k}"/>`).join('')}</node>`;
  }

  export(path, interfaces) { this.handlers.set(path, interfaces); }

  call({ destination, path, interface: iface, member, signature = '', body = [], timeoutMs = 10000, noReply = false }) {
    const serial = this.serial++;
    const msg = encodeMessage({ type: TYPE.CALL, serial, destination, path, interface: iface, member, signature, body, flags: noReply ? 1 : 0 });
    if (noReply) { this.socket.write(msg); return Promise.resolve([]); }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(serial); reject(new Error(`${member}: no answer`)); }, timeoutMs);
      timer.unref?.();
      this.pending.set(serial, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.socket.write(msg);
    });
  }

  signal(path, iface, member, signature = '', body = []) {
    if (this.socket.destroyed) return;
    this.socket.write(encodeMessage({ type: TYPE.SIGNAL, serial: this.serial++, path, interface: iface, member, signature, body }));
  }

  dbus(member, signature = '', body = []) {
    return this.call({ destination: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', interface: 'org.freedesktop.DBus', member, signature, body });
  }

  close() { this.socket.end(); this.socket.destroy(); }
}
