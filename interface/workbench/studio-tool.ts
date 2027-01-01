/**
 * The `studio` agent tool: the Studio's pieces (models && skills/core/studio.ts) for a model that can call tools. The
 * person sees a change in the panel beside the chat while it happens, and can take it back. Offered only while the
 * Studio plugin is switched on.
 */
import { S, Studio, StudioError, kindOf, skippedNote } from '../../models && skills/core/studio.js';
import { guarded, type AgentTool } from './agent-tools.js';

const ACTIONS = ['list', 'read', 'how', 'make', 'add', 'write', 'set', 'undo', 'delete'] as const;
const SHOW = 12_000;

export function studioTools(deps: { store?: () => Studio } = {}): AgentTool[] {
  return [{
    name: 'studio', permission: 'studio',
    description: 'The person\'s Studio, beside the chat: writing (doc), sheets, slides, boards (drawings), 3D models, calendars, tasks and forms, each written as plain text. ' +
      'list: what there is. read: one piece, with what its formulas come to. how: the way a kind is written; read it before you make that kind. make: a new piece from text. ' +
      'add: text put after what is there. write: the whole piece again. set: one cell of a sheet. undo: take the last change back. delete. ' +
      'Any piece can use a value of another: {{Budget!B4}} in text, =Budget!B4 in a sheet or as a 3D size.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: [...ACTIONS] },
        name: { type: 'string', description: 'The piece, for everything but list and how' },
        kind: { type: 'string', enum: Object.keys(S.KINDS), description: 'For make and how' },
        text: { type: 'string', description: 'For make, add, write, and the value for set' },
        cell: { type: 'string', description: 'For set, e.g. B4' },
      },
      required: ['action'],
    },
    async run(a, ctx) {
      const action = String(a.action ?? ''), name = String(a.name ?? '').trim(), text = String(a.text ?? ''), kind = kindOf(String(a.kind ?? ''));
      if (!(ACTIONS as readonly string[]).includes(action)) return `[not done] action is one of: ${ACTIONS.join(', ')}.`;
      if ((action === 'make' || action === 'how') && !kind) return `[not done] kind is one of: ${Object.keys(S.KINDS).join(', ')}.`;
      if (action === 'how') return `${S.KINDS[kind!].name}: ${S.KINDS[kind!].format}`;
      if (action !== 'list' && !name) return '[not done] Say which piece.';
      return guarded(ctx, { tool: 'studio', target: `${action}${name ? ` ${name}` : ''}`, input: text ? { text: text.slice(0, 600) } : {} }, async () => {
        const store = deps.store?.() ?? new Studio();
        try {
          switch (action) {
            case 'list': return store.list().map(p => `${p.name} (${p.kind})`).join('\n') || 'The Studio is empty.';
            case 'read': { const t = store.readOut(store.need(name)); return t.length > SHOW ? `${t.slice(0, SHOW)}\n(only the first part is shown)` : t || 'It is empty.'; }
            case 'make': { const r = store.fromWords(kind!, name, text, 'AI'); return `Made ${r.piece.name}.${skippedNote(r.skipped)}`; }
            case 'add': { const r = store.add(name, text, 'AI'); return `Added to ${r.piece.name}.${skippedNote(r.skipped)}`; }
            case 'write': { const r = store.replace(name, text, 'AI'); return `Wrote ${r.piece.name}.${skippedNote(r.skipped)}`; }
            case 'set': { const r = store.set(name, String(a.cell ?? ''), text, 'AI'); return `${r.piece.name}!${String(a.cell).toUpperCase()} is ${r.shows || 'empty'}.`; }
            case 'undo': return `Took back the last change to ${store.undo(store.need(name).id).name}.`;
            default: store.remove(store.need(name).id); return 'Deleted. The person can bring it back in the Studio panel.';
          }
        } catch (e) {
          if (e instanceof StudioError) return `[not done] ${e.message}`;
          throw e;
        }
      });
    },
  }];
}
