/**
 * Kimi as a part of the network, not an AI beside it.
 *
 * Owner, 2026-12-31: "I want it to run in my network", and on the card about what that means: "Kimi as a part of my
 * network". So when Kimi is chosen, the mesh gets three neurons for it, the same way every tool has its neurons
 * (tool-neurons.ts):
 *
 *   kimi.hear   its neuron. The mesh hears a message first (the mesh pass in llm.js), then Kimi is called, and the call is
 *               that neuron firing. When the network fires it by itself and writes kimi.hear({"text":".."}), Kimi is asked that.
 *   1 and 0     the pair on which the mesh hears what Kimi said, as command code: kimi.hear({}) and result(`..`)
 *
 * With NEUROCLAW_WRITING_NEURONS=on there is no such pair: the answer comes in on kimi.hear's own neuron and then those of the
 * commands and letters (writing-neurons.ts).
 *
 * What the person reads leaves through the same step as the mesh's own words, as say(`..`).
 *
 * The neurons are wired, not taught: Kimi is called for every message, the mesh does not choose yet. Kimi's sums still run in
 * their own thread of this program, so that the app does not freeze while it thinks. Kimi has its word table inside, unless
 * NEUROCLAW_ONLY_BUN_LOOP=on; the mesh has none. Without Kimi chosen (the default) none of this is there.
 */
import type { NeuronToolSource, ToolCallEvent, ToolOrigin, ToolSpec } from "./tool-neurons.js";
import { HEAR } from "./open-model/command-io.js";

export const KIMI_PART = "kimi";
/** How much of a reply the mesh hears back. Every byte is 16 steps of the whole mesh, on the same computer Kimi needs. */
export const HEARD_BACK = 160;

export class KimiPart implements NeuronToolSource {
  private readonly watching = new Set<(event: ToolCallEvent) => void>();
  private busy = 0;

  /** `ask` puts a text of the network's own to Kimi; null when Kimi is not ready. */
  constructor(private readonly ask: (text: string) => Promise<string | null>) {}

  getPluginId(): string { return KIMI_PART; }
  getTools(): ToolSpec[] {
    return [{ name: HEAR, description: "Kimi, a language model that is a part of this network, reads a text and answers it", args: ["text"], resultChars: HEARD_BACK }];
  }
  onToolCall(observer: (event: ToolCallEvent) => void): () => void {
    this.watching.add(observer);
    return () => { this.watching.delete(observer); };
  }

  /** A person's message: `reply` gets Kimi's answer, and the network feels the call and hears the answer. Null: Kimi did not answer. */
  async answer(reply: () => Promise<string | null>): Promise<string | null> {
    const startedAt = Date.now();
    this.busy++;
    let said: string | null;
    try { said = await reply(); } finally { this.busy--; }
    // The mesh heard the message itself already, so the text is not sent through its neurons a second time.
    if (said !== null) this.tell({ args: {}, origin: "direct", ok: true, result: said, startedAt });
    return said;
  }

  /** The network's neuron fired (or code called it by name). One at a time, so it can never go round by itself for ever. */
  async callTool(name: string, args: Record<string, unknown>, origin: ToolOrigin): Promise<ToolCallEvent> {
    const startedAt = Date.now(), text = typeof args.text === "string" ? args.text.trim() : "";
    const failed = (error: string) => this.tell({ tool: name, args, origin, ok: false, error, startedAt });
    if (name !== HEAR) return failed(`Kimi has no command "${name}".`);
    if (!text) return failed("There is no text for Kimi.");
    if (this.busy) return failed("Kimi is busy.");
    this.busy++;
    try {
      const said = await this.ask(text);
      return said === null ? failed("Kimi is not ready.") : this.tell({ args, origin, ok: true, result: said, startedAt });
    } catch (e) {
      return failed(e instanceof Error ? e.message : String(e));
    } finally { this.busy--; }
  }

  private tell(e: Omit<ToolCallEvent, "plugin" | "tool" | "endedAt"> & { tool?: string }): ToolCallEvent {
    const event: ToolCallEvent = { tool: HEAR, ...e, plugin: KIMI_PART, endedAt: Date.now() };
    for (const w of this.watching) { try { w(event); } catch { /* a watcher that fails never costs the person the reply */ } }
    return event;
  }
}
