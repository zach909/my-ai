/** Every part of the app the round review can hear from, so its page can also show the ones that have not run yet. */
import type { PartKind } from '../../plugin_manager/observe.js';
import { watchableParts } from '../../src/part-watch.js';
import type { WebServer } from '../web-server.js';
import { toolsFor } from './agent-executor.js';
import { sharedWorkbenchService } from './service.js';
import { skillFiles } from './skill-files.js';
import { slashList } from './slash.js';

export interface KnownPart { kind: PartKind; id: string }

export async function knownParts(server: WebServer): Promise<KnownPart[]> {
  const out: KnownPart[] = [];
  const add = (kind: PartKind, ids: Iterable<string>): void => { for (const id of ids) out.push({ kind, id }); };
  const wb = sharedWorkbenchService().get();
  add('step', [...server.runner.plugins.describe(), ...server.runner.getLLM().brainPlugins.describe()].map(p => p.id));
  add('core', watchableParts());
  add('plugin', server.runner.registry.listActivePlugins().map(p => p.id));
  add('tool', (await toolsFor(wb.agents().find(a => a.name === 'build')!, wb, { list: () => [], run: async () => ({ status: 'declined', text: '' }) })).map(t => t.name));
  add('agent', wb.agents().map(a => a.name));
  add('skill', skillFiles(wb.root).map(s => s.name));
  add('command', slashList(wb).filter(c => c.from !== 'skill').map(c => c.name));
  for (const p of server.hostedPlugins()) add(p.phase === 'boot' ? 'job' : 'route', [p.id]);
  const seen = new Set<string>();
  return out.filter(p => { const k = `${p.kind}:${p.id}`; return !seen.has(k) && !!seen.add(k); });
}
