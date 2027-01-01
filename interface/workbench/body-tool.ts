/**
 * The `body` agent tool: the AI moves its own body (models && skills/core/body-control.ts).
 * Offered only while the person has a body on the screen. It changes nothing but that picture, so it does not ask.
 */
import { BODY, BODY_DESCRIPTION, BODY_JOINTS, BODY_MOVES, bodyOnScreen, moveBody } from '../../models && skills/core/body-control.js';
import type { AgentTool } from './agent-tools.js';

export const BODY_TOOL: AgentTool = {
  name: BODY, permission: 'chat', description: BODY_DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      move: { type: 'string', enum: Object.keys(BODY_MOVES), description: 'A move by name' },
      seconds: { type: 'number', description: 'How long it lasts' },
      steps: { type: 'array', description: 'Several moves or poses, one after another', items: { type: 'object' } },
      ...Object.fromEntries(Object.entries(BODY_JOINTS).map(([k, j]) => [k, { type: 'number', description: `${j[3]} (${j[1]} to ${j[2]})` }])),
    },
  },
  async run(a) {
    try { return moveBody(a); } catch (e) { return `[not done] ${(e as Error).message}`; }
  },
};
export const bodyTools = (): AgentTool[] => (bodyOnScreen() ? [BODY_TOOL] : []);
