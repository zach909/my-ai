/** Plugin "bun-commands-routes". The commands the AI runs. */

import type { ServerPlugin } from '../server-plugins.js';

export const bunCommandsRoutes: ServerPlugin = {
  id: 'bun-commands-routes',
  description: 'The commands the AI runs.',
  order: 212,
  routes: [
    // GET /api/bun-commands — which runtime carries the AI's work (Bun commands by default, the Zip Loop with
    // NEUROCLAW_ZIP_LOOP=on; core/runtime.ts) and the last commands it ran, as text (core/bun-commands.ts).
    {
      match: (pathname, method) => pathname === '/api/bun-commands' && method === 'GET',
      handle: async ({ server, res, url: parsedUrl }) => {
        const { runtime } = await import('../../models && skills/core/runtime.js');
        const { sharedBunCommands, commandLine, commandIcon, commandGlyph } = await import('../../models && skills/core/bun-commands.js');
        const n = Math.max(1, Math.min(64, Number(parsedUrl.searchParams.get('n')) || 20));
        // ?since=<ms>: only commands started at or after then (the thinking pop-ups ask for the ones of this turn).
        const since = Number(parsedUrl.searchParams.get('since')) || 0;
        const log = sharedBunCommands();
        const commands = log.recent(n).filter((c) => !since || c.at - (c.ms ?? 0) >= since - 1000);
        // running: the commands going on right now (agent tools, plugins). Each command has its emoji (icon) and its
        // drawn icon (glyph, interface/command-icons.ts) for the pop-ups.
        const running = log.running().filter((c) => !since || c.at >= since - 1000).map((c) => ({ ...c, icon: commandIcon(c.command), glyph: commandGlyph(c.command) }));
        server.sendJson(res, { runtime: runtime(), commands: commands.map((c) => ({ ...c, icon: commandIcon(c.command), glyph: commandGlyph(c.command) })), running, lines: commands.map(commandLine) });
        return true;
      },
    },
  ],
  start: () => undefined,
};
