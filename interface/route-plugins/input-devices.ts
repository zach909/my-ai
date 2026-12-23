/** Plugin "input-devices-routes". The keyboards, mice and touch screens this computer has. */

import type { ServerPlugin } from '../server-plugins.js';

export const inputDevicesRoutes: ServerPlugin = {
  id: 'input-devices-routes',
  description: 'The keyboards, mice and touch screens this computer has.',
  order: 138,
  routes: [
    // ── Input-device enumeration (names/counts of connected mice and
    // keyboards; never a live event stream -- see each module's header for
    // why) ────────────────────────────────────────────────────────────────
    // Linux: models && skills/core/linux-input-devices.ts, /proc/bus/input/devices.
    // Windows: models && skills/core/windows-input-devices.ts, PowerShell/WMI.
    // macOS: models && skills/core/macos-input-devices.ts, ioreg.
    // Elsewhere (ChromeOS/Android/iOS): no device enumeration exists; reported honestly.
    {
      match: (pathname, method) => pathname === '/api/input-devices' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          if (process.platform === 'linux') {
            const { listInputDevices, summarizeDevices } = await import('../../models && skills/core/linux-input-devices.js');
            const result = listInputDevices();
            server.sendJson(res, { ...result, summary: summarizeDevices(result.devices) });
          } else if (process.platform === 'win32') {
            const { listInputDevices, summarizeDevices } = await import('../../models && skills/core/windows-input-devices.js');
            const result = await listInputDevices();
            server.sendJson(res, { ...result, summary: summarizeDevices(result.devices) });
          } else if (process.platform === 'darwin') {
            const { listInputDevices, summarizeDevices } = await import('../../models && skills/core/macos-input-devices.js');
            const result = await listInputDevices();
            server.sendJson(res, { ...result, summary: summarizeDevices(result.devices) });
          } else {
            server.sendJson(res, { available: false, reason: `No input-device enumeration is implemented for ${process.platform}.`, devices: [], summary: {} });
          }
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
