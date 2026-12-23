/** Plugin "system-install-routes". The live USB and installing to a disk. */
import { spawn } from 'node:child_process';
import type { ServerPlugin } from '../server-plugins.js';

export const systemInstallRoutes: ServerPlugin = {
  id: 'system-install-routes',
  description: 'The live USB and installing to a disk.',
  order: 154,
  routes: [
    // GET /api/system/live-usb — "workable just by running the USB and
    // also then it should also have the option to install it onto the
    // operating system." NEUROCLAW_LIVE_USB=1 is set only by
    // live-usb/config/includes.chroot/etc/systemd/system/neuroclaw.service,
    // so this is false (and the install option stays hidden) on every
    // normal install/dev machine -- there's nothing to "install" a normal
    // checkout into.
    {
      match: (pathname, method) => pathname === '/api/system/live-usb' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { liveUsb: process.env.NEUROCLAW_LIVE_USB === '1' });
        return true;
      },
    },
    // POST /api/system/install — launches Calamares, the graphical
    // installer used by a wide range of distros, including Parrot OS
    // (see store/wiki/ParrotOSTools.md for the one already documented
    // here). A kiosk browser has no window chrome and the live session shows no
    // desktop under it (openbox runs nothing but this one fullscreen
    // window) -- there is no icon to click, so the app itself is the only
    // place "install this" can live. 404s outside a live-USB boot: this is
    // not a general-purpose "run an arbitrary GUI program" endpoint, and
    // must not become one just because the live-usb check moves elsewhere
    // later.
    {
      match: (pathname, method) => pathname === '/api/system/install' && method === 'POST',
      handle: async ({ server, res }) => {
        if (process.env.NEUROCLAW_LIVE_USB !== '1') {
          server.sendJson(res, { error: 'Not running from a live USB -- nothing to install from here.' }, 404);
          return true;
        }
        try {
          const child = spawn('calamares', [], { detached: true, stdio: 'ignore' });
          child.on('error', () => {});
          child.unref();
          server.sendJson(res, { launched: true });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
