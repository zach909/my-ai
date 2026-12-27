/**
 * Plugin "command-neurons": one neuron in the mesh for every document command (up, down, find, write, say ...) and every
 * built-in command of the agent (read_file, bash, web_search ...). Owner, 2026-12-27: "it should have one for everything".
 *
 *   out   one neuron a command. In a command loop on the mesh (core/command-loop.ts meshBrain) it says yes or no when the
 *         loop comes to it. Any command the AI runs, whichever way, drives its neuron too.
 *   in    one pair (1 and 0) for all of them, where what came back is heard
 *
 * Exists only with NEUROCLAW_COMMAND_LOOPS=on. The neurons are wired, not taught. One that fires by itself is not a
 * person's yes: the tool gate holds this plugin for approval (RISKY_TOOLS), and a document command does nothing outside
 * a loop.
 */
import { ToolPlugin, type ToolCallEvent } from "../plugin_manager/sdk.js";
import type { PluginDefinition } from "../plugin_manager/types.js";
import { BUILTIN_TOOLS, type ToolContext } from "../interface/workbench/agent-tools.js";
import { DOCUMENT_COMMANDS, splitSeed } from "../models && skills/core/command-loop.js";
import { sharedBunCommands } from "../models && skills/core/bun-commands.js";

/** What the Access page must allow before a neuron may run it. */
const CAPABILITY: Record<string, string> = {
  bash: "terminal.execute", agent: "terminal.execute", use_plugin: "terminal.execute", write_file: "files.write", edit_file: "files.write",
};

/** The gate and the Access page have been asked by the time a command runs here (ToolNeuronLayer.step). */
const direct = (): ToolContext => ({
  root: process.cwd(), todos: [],
  runTool: async (_req, fn) => ({ ok: true, verdict: { decision: "allow", reason: "" }, value: await fn(), notes: [] }),
});

export class CommandNeuronsPlugin extends ToolPlugin {
  constructor(definition: PluginDefinition) {
    super(definition);
    for (const c of DOCUMENT_COMMANDS) {
      this.defineTool({ name: c.name, description: c.about, args: [], run: async () => { throw new Error(`${c.name} works only inside a command loop.`); } });
    }
    for (const t of BUILTIN_TOOLS) {
      const required = t.parameters.required ?? [];
      this.defineTool({
        name: t.name, description: t.description,
        args: required, optionalArgs: Object.keys(t.parameters.properties).filter((k) => !required.includes(k)),
        capability: CAPABILITY[t.name] ?? "files.read",
        run: async (args) => {
          const text = await t.run(args, direct());
          if (text.startsWith("[not done]")) throw new Error(text.slice(10).trim());
          return text;
        },
      });
    }
  }

  /** Whoever watches this plugin also sees the commands the AI ran by itself: that is how their neurons feel them. */
  override onToolCall(observer: (event: ToolCallEvent) => void): () => void {
    const own = super.onToolCall(observer);
    const ran = sharedBunCommands().onDone((c) => {
      const { command } = splitSeed(c.command);
      if (!this.getTool(command)) return;
      const endedAt = c.at + (c.ms ?? 0);
      observer({ plugin: this.getPluginId(), tool: command, args: { input: c.input }, origin: "direct", ok: c.ok, ...(c.ok ? { result: c.output } : { error: c.output }), startedAt: c.at, endedAt });
    });
    return () => { own(); ran(); };
  }

  /** These are called by name, not by a sentence. */
  override wouldAct(): boolean { return false; }
  override async onMessage(): Promise<unknown> { return null; }
}
