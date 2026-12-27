/**
 * Plugin "runtime-commands": neurons for Zach's 13 runtime and file commands (interface/workbench/runtime-tools.ts).
 *
 * Every command has three neurons of its own in the mesh (models && skills/core/tool-neurons.ts):
 *   out   one neuron; when it fires, the command runs, with its arguments from plugins/runtime-commands/<command>.json
 *   in    a pair (1 and 0) that only this command's results come back on
 * A command the AI runs through the harness fires its neuron and comes back on its pair too.
 *
 * Exists only with NEUROCLAW_RUNTIME_COMMANDS=on. A neuron firing is not a person's yes, so the tool gate holds every one
 * for approval (RISKY_TOOLS), as it does for the terminal.
 */
import { ToolPlugin, type ToolCallEvent } from "../plugin_manager/sdk.js";
import type { PluginDefinition } from "../plugin_manager/types.js";
import { onRuntimeCommand, RUNTIME_COMMANDS } from "../interface/workbench/runtime-tools.js";
import type { ToolContext } from "../interface/workbench/agent-tools.js";

/** What the Access page must allow before a neuron may run it. */
const CAPABILITY: Record<string, string> = {
  initialize_engine: "terminal.execute", manage_memory: "terminal.execute", handle_system_calls: "terminal.execute", overwrite_and_save: "files.write",
};

/** The gate and the Access page have been asked by the time a tool runs here (ToolNeuronLayer.step). */
const direct = (): ToolContext => ({
  root: process.cwd(), todos: [],
  runTool: async (_req, fn) => ({ ok: true, verdict: { decision: "allow", reason: "" }, value: await fn(), notes: [] }),
});

export class RuntimeCommandsPlugin extends ToolPlugin {
  constructor(definition: PluginDefinition) {
    super(definition);
    for (const t of RUNTIME_COMMANDS) {
      const required = t.parameters.required ?? [];
      this.defineTool({
        name: t.name, description: t.description, ownInput: true,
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

  /** Whoever watches this plugin also sees the commands the AI ran through the harness. */
  override onToolCall(observer: (event: ToolCallEvent) => void): () => void {
    const own = super.onToolCall(observer);
    const harness = onRuntimeCommand((e) => observer({
      plugin: this.getPluginId(), tool: e.tool, args: e.args, origin: "direct", ok: e.ok,
      ...(e.ok ? { result: e.text } : { error: e.text }), startedAt: e.startedAt, endedAt: e.endedAt,
    }));
    return () => { own(); harness(); };
  }

  /** These are called by name, not by a sentence. */
  override wouldAct(): boolean { return false; }
  override async onMessage(): Promise<unknown> { return null; }
}
