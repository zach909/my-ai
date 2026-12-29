/**
 * Code plugin: the chat's hands on the code files (interface/workbench/code-files.ts). The same files are on the /code
 * page, and the agent tool harness reaches them as its `code` tool.
 *
 *   code list
 *   code save hello.py: print("hi")      the code can be on the lines after it, and inside a ``` fence
 *   code show hello.py
 *   code run hello.py                    or: code run hello.py: what it reads as input
 *   code run python: print(1 + 1)        without keeping it
 *   code delete hello.py                 and code undo hello.py
 *
 * Running is off until the owner turns it on, on the Code page; nothing written here can turn it on. It does not ask
 * before it changes a file: it can only reach its own folder, and every change can be undone.
 *
 * Dispatch is strict, like the other chat plugins: null unless the text is one of these commands, so a message that is
 * only about code goes on to the AI.
 */
import type { PluginDefinition } from "../plugin_manager/types.js";
import { BasePlugin } from "../plugin_manager/sdk.js";
import { CodeError, CodeFiles, describeRun, languageOf, runCode, runSwitch, unfence } from "../interface/workbench/code-files.js";

const USAGE =
  "Code commands:\n" +
  "  code list\n" +
  "  code save hello.py: print(\"hi\")\n" +
  "  code show hello.py\n" +
  "  code run hello.py, or code run hello.py: what it reads as input\n" +
  "  code run python: print(1 + 1)\n" +
  "  code delete hello.py, and code undo hello.py\n" +
  "It runs JavaScript, TypeScript, Python and shell. You can also write, run and see everything on the Code page (/code).";

const NAME = String.raw`[\p{L}\p{N}_][\p{L}\p{N}_-]*(?:\.[\p{L}\p{N}_-]+)+`;
const BARE = /^code\s+(list|help)[.!?]*$/i;
const ONE = new RegExp(`^code\\s+(show|run|delete|undo)\\s+(${NAME})$`, "iu");
const BODY = new RegExp(`^code\\s+(save|run)\\s+(${NAME}|[a-z0-9]+)\\s*:([\\s\\S]*)$`, "iu");

interface Command { verb: string; name: string; body: string | null }

export class CodePlugin extends BasePlugin {
  constructor(definition: PluginDefinition) {
    super(definition);
  }

  describeCapabilities() {
    return {
      commands: ["code list", "code save", "code show", "code run", "code delete", "code undo", "code help"],
      nouns: ["code files"],
    };
  }

  private read(message: unknown): Command | null {
    const input = (typeof message === "string" ? message : String(message ?? "")).trim();
    const bare = BARE.exec(input);
    if (bare) return { verb: bare[1].toLowerCase(), name: "", body: null };
    const one = ONE.exec(input);
    if (one) return { verb: one[1].toLowerCase(), name: one[2], body: null };
    const m = BODY.exec(input);
    // "code run faster: any tips?" is a sentence: without an ending in the name, it has to be a language.
    if (!m || (!m[2].includes(".") && (m[1].toLowerCase() === "save" || !languageOf(m[2])))) return null;
    return { verb: m[1].toLowerCase(), name: m[2], body: m[3] };
  }

  override wouldAct(message: unknown): boolean { return this.read(message) !== null; }

  override async onMessage(message: unknown): Promise<unknown> {
    const cmd = this.read(message);
    if (!cmd) return null;
    try { return await this.run(cmd); } catch (e) {
      if (e instanceof CodeError) return e.message;
      throw e;
    }
  }

  private async run({ verb, name, body }: Command): Promise<string> {
    const files = new CodeFiles();
    switch (verb) {
      case "list": {
        const all = files.list(), gone = files.deleted();
        const lines = all.map(f => `${f.name} (${f.bytes} bytes)`);
        if (!all.length) lines.push("There are no code files yet. Make one like this: code save hello.py: print(\"hi\")");
        if (gone.length) lines.push(`Deleted, and undo can bring them back: ${gone.join(", ")}`);
        if (!runSwitch().on) lines.push("Running code is switched off. You can turn it on, on the Code page (/code).");
        return lines.join("\n");
      }
      case "show": return files.read(name) || `${name} is empty.`;
      case "save": {
        const code = unfence((body ?? "").replace(/^ /, "")).text;
        if (!code.trim()) return `Put the code after the colon: code save ${name}: ...`;
        files.save(name, code.endsWith("\n") ? code : `${code}\n`);
        return `Saved ${name}. To run it: code run ${name}`;
      }
      case "run": {
        if (name.includes(".")) return describeRun(await runCode({ name, input: body === null ? undefined : body.replace(/^[ \n]/, "") }, { files }));
        return describeRun(await runCode({ language: name, text: unfence((body ?? "").replace(/^ /, "")).text }, { files }));
      }
      case "delete": files.remove(name); return `Deleted ${name}. To bring it back: code undo ${name}`;
      case "undo": files.undo(name); return `Took back the last change to ${name}.`;
      default: return USAGE;
    }
  }
}
