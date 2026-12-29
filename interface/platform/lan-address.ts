/**
 * The addresses another device on the same network (a phone) can open this server at, best first.
 *
 * `<name>.local` comes first: Linux desktops with Avahi (Debian's desktop has it), macOS and iPhones understand it,
 * and it stays the same when the router hands out a new number, which would break an icon on a Home Screen.
 * Then the plain numbers. Networks that only exist inside this computer (Docker, virtual machines) are left out.
 */
import { hostname, networkInterfaces } from 'node:os';

const INSIDE_ONLY = /^(docker|br-|veth|virbr|vmnet|vboxnet|lxc|lxd|podman|cni|flannel)/i;

type Interfaces = Record<string, Array<{ family: string | number; address: string; internal: boolean }> | undefined>;

export function lanAddresses(port: number, name: string = hostname(), nets: Interfaces = networkInterfaces() as Interfaces): string[] {
  const numbers: string[] = [];
  for (const [device, list] of Object.entries(nets)) {
    if (INSIDE_ONLY.test(device)) continue;
    for (const a of list ?? []) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal && !a.address.startsWith('169.254.')) numbers.push(a.address);
    }
  }
  const short = name.split('.')[0].toLowerCase();
  const names = numbers.length > 0 && /^[a-z0-9-]+$/.test(short) && short !== 'localhost' ? [`${short}.local`] : [];
  return [...names, ...numbers].map((h) => `http://${h}:${port}`);
}

/** What to print when the server can be reached from other devices. `setupCode` is given only while no password is set. */
export function lanMessage(addresses: string[], setupCode: string | null): string {
  if (addresses.length === 0) return 'No network address found: connect this computer to your Wi-Fi or router, then start again.';
  return [
    '',
    'Open NeuroClaw on your phone (same Wi-Fi). Use the first address that opens:',
    ...addresses.map((a) => `    ${a}`),
    ...(setupCode ? [`The first time, choose a password there. Setup code: ${setupCode}`] : []),
    'iPhone: open it in Safari, then Share > Add to Home Screen (docs/IPHONE.md).',
    '',
  ].join('\n');
}
