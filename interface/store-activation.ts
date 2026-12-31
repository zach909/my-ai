/**
 * Loading what an installed item carries: its memories, and its neurons into the shared mesh.
 *
 * Installing used to stop at copying files -- nothing ever read them back, so an
 * installed skill was inert. This is the second half, shared by the Store's
 * install route and the private library's "use here".
 */

import { planActivation } from '../models && skills/core/store-install.js';

export interface Activated { remembered: number; joinedMesh: number; from: string[]; note?: string }

export async function activateInstalled(kind: string, name: string): Promise<Activated> {
  // Installing already put it in the automations list (store-install.ts, KindInstaller). It waits there for the owner.
  if (kind === 'automations') return { remembered: 0, joinedMesh: 0, from: [], note: `${name} is in your automations, off. It does nothing until you turn it on.` };
  const plan = planActivation(kind, name);
  let remembered = 0;
  let joinedMesh = 0;

  // A net skill joins the shared all-to-all mesh, which is what makes it part of the network rather than a
  // note about one. A prompting skill carries no neurons and simply does not reach this.
  if (plan.neurons.length > 0) {
    try {
      const { getNeuroclawSystem } = await import('../src/index.js');
      const system = await getNeuroclawSystem();
      joinedMesh = system.pluginRegistry.joinMesh(`installed:${kind}/${name}`, name, plan.neurons.length).length;
    } catch (err) {
      // Failing to wire the mesh must not lose the install: the files are on disk and the memories still load.
      console.warn('[store] could not wire the installed skill into the mesh:', err instanceof Error ? err.message : err);
    }
  }
  if (plan.memories.length > 0) {
    const { getNeuroclawSystem } = await import('../src/index.js');
    const system = await getNeuroclawSystem();
    for (const memory of plan.memories) {
      system.memory.remember(memory.content, { importance: 0.7, tags: memory.tags, payload: memory.payload, pinned: true });
      remembered++;
    }
  }
  return { remembered, joinedMesh, from: plan.from, note: plan.nothingLoadable };
}
