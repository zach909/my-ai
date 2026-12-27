/**
 * Reality plugin: the mapper's map of every galaxy down to every particle (models && skills/core/reality.ts), from chat.
 *
 *   reality look <place>     what is there, and what is inside it
 *   reality run <place>      simulate it; each run that passes makes the next one harder
 *   reality go               somewhere at random
 *   reality list             the places run on this computer, and those on the shared wiki
 *   reality share <place>    put how far a place has got on the shared wiki
 *
 * Strict dispatch: anything that is not one of these is ordinary chat ("reality is strange").
 */
import type { PluginDefinition } from "../plugin_manager/types.js";
import { BasePlugin } from "../plugin_manager/sdk.js";
import { RealityError, anywhere, look, run, share, sharedPlaces, visited, type RealityPlace } from "../models && skills/core/reality.js";

const COMMAND = /^reality(?:\s+(?:(look|run|share)(?:\s+(?:at\s+)?(.+))?|(go|list|help)))?$/i;

const USAGE =
  "Reality: a map of every galaxy down to every particle.\n" +
  "  reality look <place>: what is there (earth, milky way, electron, or an address like galaxy-7/star-2)\n" +
  "  reality run <place>: simulate it; each run that passes makes the next one harder\n" +
  "  reality go: somewhere at random\n" +
  "  reality list: places run here and on the shared wiki\n" +
  "  reality share <place>: put how far it has got on the shared wiki\n" +
  "The page is /reality.";

const describe = (p: RealityPlace): string => [
  `${p.name} (${p.real ? "real" : "made up from what is typical"}), address ${p.path || "universe"}`,
  ...p.facts.map(([k, v]) => `  ${k}: ${v}`),
  p.inside ? `  Inside it: ${String(p.count_say)}, from ${p.path ? `${p.path}/` : ""}${p.inside}-0` : "  Nothing smaller is known inside it.",
  `  Hardest run passed: level ${p.best} of ${p.top}`,
].join("\n");

export class RealityPlugin extends BasePlugin {
  constructor(definition: PluginDefinition) {
    super(definition);
  }

  describeCapabilities() {
    return {
      commands: ["reality look <place>", "reality run <place>", "reality go", "reality list", "reality share <place>"],
      verbs: ["simulate"],
      nouns: ["reality", "universe", "galaxy", "galaxies"],
    };
  }

  wouldAct(message: unknown): boolean {
    return COMMAND.test(String(message ?? "").trim());
  }

  override async onMessage(message: unknown): Promise<unknown> {
    const m = COMMAND.exec((typeof message === "string" ? message : String(message ?? "")).trim());
    if (!m) return null;
    const verb = (m[1] ?? m[3] ?? "help").toLowerCase();
    const reply = (result: string): { tool: string; result: string } => ({ tool: "reality", result });
    try {
      switch (verb) {
        case "look": return reply(describe(await look(m[2])));
        case "run": return reply((await run(m[2])).say);
        case "go": return reply(describe(await anywhere()));
        case "share": return reply((await share(m[2])).say);
        case "list": {
          const [mine, shared] = [await visited(), await sharedPlaces()];
          const lines = (title: string, rows: string[]): string => (rows.length ? `${title}\n${rows.slice(0, 20).map(r => `  ${r}`).join("\n")}` : `${title}\n  none yet`);
          return reply([lines("Run on this computer:", mine.map(p => `level ${p.best}  ${p.name}`)), lines("On the shared wiki:", shared.map(p => `level ${p.level}  ${p.title}`))].join("\n"));
        }
        default: return reply(USAGE);
      }
    } catch (e) {
      if (e instanceof RealityError) return reply(e.message);
      throw e;
    }
  }
}
