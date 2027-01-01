/**
 * Plugin "body": the AI's body on the screen, for the network and by name in chat.
 *
 * Every move has a neuron of its own in the mesh (models && skills/core/tool-neurons.ts): when it fires, the body does it,
 * and the neuron fires too when anyone asks for the move in chat:
 *
 *   body wave          one move (wave, walk, dance, jump, nod ...)
 *   body bow, wave     several, one after another
 *   body moves         the list
 *
 * Strict dispatch: anything else ("my body hurts") is ordinary chat. The body itself is picked on /avatar.
 */
import { ToolPlugin } from "../plugin_manager/sdk.js";
import type { PluginDefinition } from "../plugin_manager/types.js";
import { BODY_MOVES, bodyOnScreen, moveBody } from "../models && skills/core/body-control.js";

const NAMES = Object.keys(BODY_MOVES);
const COMMAND = new RegExp(`^(?:body|avatar)\\s+(moves|(?:${NAMES.join("|")})(?:(?:\\s*,\\s*(?:then\\s+)?|\\s+(?:and\\s+)?(?:then\\s+)?)(?:${NAMES.join("|")}))*)[.!]?$`, "i");

export class BodyPlugin extends ToolPlugin {
  constructor(definition: PluginDefinition) {
    super(definition);
    for (const move of NAMES) {
      this.defineTool({ name: move, description: `The AI's body on the screen: ${BODY_MOVES[move]}`, args: [], optionalArgs: ["then"], run: async (a) => moveBody({ move }, a.then === true) });
    }
  }

  describeCapabilities() {
    return { commands: ["body <move>", "body moves"], verbs: [], nouns: ["body", "avatar"] };
  }

  override wouldAct(message: unknown): boolean { return COMMAND.test(String(message ?? "").trim()); }

  override async onMessage(message: unknown): Promise<unknown> {
    const m = COMMAND.exec(String(message ?? "").trim());
    if (!m) return null;
    const reply = (result: string) => ({ tool: "body", result });
    if (m[1].toLowerCase() === "moves") return reply(`The body can: ${NAMES.map((n) => `${n} (${BODY_MOVES[n]})`).join(", ")}.`);
    if (!bodyOnScreen()) return reply("There is no body on the screen. Pick a man or a woman on the avatar page (/avatar) first.");
    const moves = m[1].toLowerCase().match(/[a-z]+/g)!.filter((w) => NAMES.includes(w));
    for (const [i, move] of moves.entries()) await this.callTool(move, i ? { then: true } : {}, "message");
    return reply(`Moving: ${moves.join(", then ")}.`);
  }
}
