/**
 * The menu bar icon (scripts/tray/): its own D-Bus wire format, the icon pixels, the menu, and,
 * when this machine has a dbus-daemon, the real thing on a private session bus: the icon registers with a stand-in
 * StatusNotifierWatcher, a tray host reads its properties and menu, and a click reaches the app.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { Bus, decodeMessage, encodeMessage, messageLength, splitSignature, variant, TYPE } from '../../scripts/tray/dbus.mjs';
import { drawIcon, ringOutline, toArgb } from '../../scripts/tray/icon.mjs';
import { describeStatus, menuItems, startTray } from '../../scripts/tray/tray.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

test('signatures split into whole types', () => {
  assert.deepEqual(splitSignature('a{sv}i(ia{sv}av)as'), ['a{sv}', 'i', '(ia{sv}av)', 'as']);
});

test('messages round-trip through the wire format, alignment included', () => {
  const body = [7, [0, new Map([['children-display', variant('s', 'submenu')]]), [variant('(ia{sv}av)', [10, new Map([['label', variant('s', 'Open')], ['enabled', variant('b', true)]]), []])]], [[16, 16, Buffer.from([1, 2, 3])]], 2n ** 40n];
  const raw = encodeMessage({ type: TYPE.RETURN, serial: 9, replySerial: 4, destination: ':1.5', signature: 'u(ia{sv}av)a(iiay)t', body });
  assert.equal(messageLength(raw), raw.length);
  assert.equal(messageLength(raw.subarray(0, raw.length - 1)), 0);
  const m = decodeMessage(raw);
  assert.equal(m.replySerial, 4);
  assert.equal(m.destination, ':1.5');
  assert.equal(m.body[0], 7);
  assert.equal(m.body[1][1].get('children-display').value, 'submenu');
  const child = m.body[1][2][0].value;
  assert.equal(child[0], 10);
  assert.equal(child[1].get('label').value, 'Open');
  assert.equal(child[1].get('enabled').value, true);
  assert.deepEqual([...m.body[2][0][2]], [1, 2, 3]);
  assert.equal(m.body[3], 2n ** 40n);
});

test('the icon is the ring, readable on light and dark panels, with a dot only when asked', () => {
  const outline = ringOutline(path.join(ROOT, 'public', 'icon.svg'));
  assert.ok(outline.length > 50, 'the logo path was read');
  const plain = drawIcon(22, outline);
  const dotted = drawIcon(22, outline, { badge: 'unseen' });
  const alpha = (px, x, y) => px[(y * 22 + x) * 4 + 3];
  assert.equal(alpha(plain, 11, 11), 0, 'the middle is see-through');
  assert.ok(plain.some((v, i) => i % 4 === 3 && v > 200), 'the band is solid');
  assert.ok(plain.some((v, i) => i % 4 === 0 && plain[i + 3] > 100 && v < 60), 'a dark edge for light panels');
  const at = (px, x, y) => [...px.subarray((y * 22 + x) * 4, (y * 22 + x) * 4 + 4)];
  assert.ok(at(dotted, 17, 4)[3] > 200 && at(dotted, 17, 4)[0] > 230, 'the dot is drawn top right, white');
  assert.notDeepEqual(at(plain, 17, 4), at(dotted, 17, 4));
  for (let i = 0; i < plain.length; i += 4) if (plain[i + 3] > 128) assert.ok(Math.abs(plain[i] - plain[i + 2]) < 4, 'grey only: no orange, no blue');
  const argb = toArgb(plain);
  assert.equal(argb[1], plain[0]); assert.equal(argb[0], plain[3]);
  assert.ok(ringOutline('/no/such/file.svg').length > 50, 'a circle when the logo is missing');
});

test('the menu says what is going on and offers the actions', () => {
  const s = describeStatus({ status: { running: true, openModel: { state: 'ready', model: 'kimi-k3.1' } }, autonomy: { on: true, level: 'auto', unseen: 3 } });
  assert.equal(s.state, 'ready');
  assert.equal(s.headline, 'NeuroClaw is running');
  assert.deepEqual(s.lines, ['Replies: kimi-k3.1 (ready)', 'Autonomy: auto, 3 new']);
  const items = menuItems({ ...s, keepRunning: true });
  assert.deepEqual(items.filter((i) => i.action).map((i) => i.action), ['open', 'popup', 'activity', 'keep', 'quit']);
  assert.equal(items.find((i) => i.action === 'keep').checked, true);
  assert.equal(items.find((i) => i.id === 1).enabled, false, 'the status lines are not buttons');
  assert.equal(describeStatus({ starting: true }).state, 'starting');
  assert.equal(menuItems(describeStatus({ starting: true })).find((i) => i.action === 'popup').enabled, false, 'no popup before the engine is up');
  assert.equal(describeStatus({ failed: 'exit 1' }).state, 'error');
  assert.equal(menuItems({ hidden: true }).find((i) => i.action === 'open').label, 'Show NeuroClaw');
});

const hasDaemon = spawnSync('dbus-daemon', ['--version'], { stdio: 'ignore' }).status === 0;

test('on a real session bus: registers with the tray, serves its menu, and clicks reach the app', { skip: !hasDaemon && 'no dbus-daemon here' }, async () => {
  const daemon = spawn('dbus-daemon', ['--session', '--nofork', '--print-address'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const address = await new Promise((resolve) => daemon.stdout.once('data', (d) => resolve(String(d).trim())));
  const env = { ...process.env, DBUS_SESSION_BUS_ADDRESS: address, XDG_CURRENT_DESKTOP: 'KDE' };
  const saved = process.env.DBUS_SESSION_BUS_ADDRESS;
  process.env.DBUS_SESSION_BUS_ADDRESS = address;
  let host; let tray;
  try {
    // A stand-in tray (what a panel runs): owns the watcher name and records who registers.
    host = await Bus.connect();
    const registered = [];
    host.export('/StatusNotifierWatcher', { 'org.kde.StatusNotifierWatcher': { RegisterStatusNotifierItem([svc], m) { registered.push([svc, m.sender]); return ['', []]; } } });
    await host.dbus('RequestName', 'su', ['org.kde.StatusNotifierWatcher', 4]);

    const actions = [];
    tray = await startTray({ env, onAction: (a) => actions.push(a) });
    assert.equal(tray.backend, 'sni');
    assert.equal(registered.length, 1);
    const [svc] = registered[0];
    assert.match(svc, /^org\.kde\.StatusNotifierItem-\d+-1$/);

    tray.update({ ...describeStatus({ status: { running: true }, autonomy: { on: true, level: 'ask', unseen: 1 } }) });
    const get = (iface, prop, p = '/StatusNotifierItem') => host.call({ destination: svc, path: p, interface: 'org.freedesktop.DBus.Properties', member: 'Get', signature: 'ss', body: [iface, prop] }).then(([v]) => v.value);
    assert.equal(await get('org.kde.StatusNotifierItem', 'Id'), 'neuroclaw');
    assert.equal(await get('org.kde.StatusNotifierItem', 'Status'), 'NeedsAttention', 'something new to look at');
    const pix = await get('org.kde.StatusNotifierItem', 'IconPixmap');
    assert.deepEqual(pix.map(([w]) => w), [16, 22, 24, 32, 48]);
    assert.equal(pix[1][2].length, 22 * 22 * 4);
    assert.equal(await get('org.kde.StatusNotifierItem', 'Menu'), '/MenuBar');
    assert.equal(await get('com.canonical.dbusmenu', 'Version', '/MenuBar'), 3);

    const [rev, layout] = await host.call({ destination: svc, path: '/MenuBar', interface: 'com.canonical.dbusmenu', member: 'GetLayout', signature: 'iias', body: [0, -1, []] });
    assert.ok(rev >= 1);
    const labels = layout[2].map((v) => v.value[1].get('label')?.value).filter(Boolean);
    assert.ok(labels.includes('Open NeuroClaw') && labels.includes('Quit NeuroClaw'), labels.join(' | '));

    await host.call({ destination: svc, path: '/StatusNotifierItem', interface: 'org.kde.StatusNotifierItem', member: 'Activate', signature: 'ii', body: [0, 0] });
    await host.call({ destination: svc, path: '/MenuBar', interface: 'com.canonical.dbusmenu', member: 'Event', signature: 'isvu', body: [30, 'clicked', variant('i', 0), 0] });
    await host.call({ destination: svc, path: '/MenuBar', interface: 'com.canonical.dbusmenu', member: 'Event', signature: 'isvu', body: [1, 'clicked', variant('i', 0), 0] });
    assert.deepEqual(actions, ['open', 'quit'], 'the status line is not clickable');
    assert.ok(labels.includes('What it did by itself (1 new)'));

  } finally {
    tray?.close(); host?.close(); daemon.kill();
    if (saved === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS; else process.env.DBUS_SESSION_BUS_ADDRESS = saved;
  }
});

test('plain GNOME (no tray) says how to get one', { skip: !hasDaemon && 'no dbus-daemon here' }, async () => {
  const daemon = spawn('dbus-daemon', ['--session', '--nofork', '--print-address'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const address = await new Promise((resolve) => daemon.stdout.once('data', (d) => resolve(String(d).trim())));
  const saved = process.env.DBUS_SESSION_BUS_ADDRESS;
  process.env.DBUS_SESSION_BUS_ADDRESS = address;
  let tray;
  try {
    tray = await startTray({ env: { XDG_CURRENT_DESKTOP: 'GNOME' } });
    assert.equal(tray.backend, 'none');
    assert.match(tray.reason, /AppIndicator/);
  } finally {
    tray?.close(); daemon.kill();
    if (saved === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS; else process.env.DBUS_SESSION_BUS_ADDRESS = saved;
  }
});

test('NEUROCLAW_TRAY=0 turns the icon off', async () => {
  assert.equal(await startTray({ env: { NEUROCLAW_TRAY: '0' } }), null);
});
