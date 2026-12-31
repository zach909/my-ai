/**
 * Database plugin: the chat's hands on the databases (models && skills/core/databases.ts). The same databases are on
 * the /database page, and the agent tool harness reaches them as its `database` tool.
 *
 *   database list
 *   database create garden.plants: name text, height number, planted date
 *   database add garden.plants: name=Tomato, height=40
 *   database show garden            or garden.plants
 *   database find garden.plants: tomato
 *   database query garden: select name from plants where height > 30
 *   database change garden: update plants set height = 45 where name = 'Tomato'
 *   database delete garden.plants   or garden
 *   database undo garden            and database redo garden
 *
 * The mapper's database is built in: database query mapper: select * from timeline where kind = 'usb'. It is read only.
 *
 * It does not ask before it changes something: it can only reach its own folder, and every change can be undone.
 *
 * Dispatch is strict, like the other chat plugins: null unless the text is one of these commands, or one of a few plain
 * ways of saying them ("what databases do I have"), so a message that only mentions a database goes on to the AI.
 */
import type { PluginDefinition } from "../plugin_manager/types.js";
import { BasePlugin } from "../plugin_manager/sdk.js";
import { Databases, DatabaseError, columnType, textTable, type Cell, type CellInput, type TableInfo } from "../models && skills/core/databases.js";

const USAGE =
  "Database commands:\n" +
  "  database list\n" +
  "  database create garden.plants: name text, height number, planted date\n" +
  "  database add garden.plants: name=Tomato, height=40\n" +
  "  database show garden, or database show garden.plants\n" +
  "  database find garden.plants: tomato\n" +
  "  database query garden: select name from plants where height > 30\n" +
  "  database change garden: update plants set height = 45 where name = 'Tomato'\n" +
  "  database delete garden.plants, or database delete garden\n" +
  "  database undo garden, and database redo garden\n" +
  "The database called mapper is what the mapper wrote down about this computer (timeline, files, now, marks). It can only be read.\n" +
  "You can also see and edit everything on the Databases page (/database).";

const COMMAND = /^databases?(?:\s+(list|create|add|show|find|query|change|delete|undo|redo|help)\b)?/i;
const SAID: Array<[RegExp, string]> = [
  [/^(?:please\s+)?(?:list|show)(?:\s+me)?(?:\s+all)?(?:\s+(?:my|the))?\s+databases[.!?]*$/i, "list"],
  [/^(?:what|which)\s+databases\s+(?:do\s+(?:i|you|we)\s+have|are\s+there)[.!?]*$/i, "list"],
  [/^(?:please\s+)?(?:make|create)(?:\s+me)?(?:\s+an?|\s+the)?(?:\s+new)?\s+database\s+(?:called|named)\s+([\p{L}\p{N}_-]+(?:\s+[\p{L}\p{N}_-]+)?)[.!?]*$/iu, "create"],
];
const SHOW_ROWS = 20;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
export const describeTable = (t: TableInfo): string => `${t.name} (${plural(t.rows, "row")}): ${t.columns.map(c => `${c.name}${c.type ? ` ${c.type.toLowerCase()}` : ""}`).join(", ")}`;

/** Splits at the commas that are not inside quotes. */
function commas(text: string): string[] {
  const parts = text.match(/(?:"(?:[^"]|"")*"|'(?:[^']|'')*'(?=\s*(?:,|$))|[^,])+/g) ?? [];
  return parts.map(p => p.trim()).filter(Boolean);
}

/** "name text, planted date" -> columns. The last word is the kind when it is one; text otherwise. */
export function parseColumns(text: string): Array<{ name: string; type: string }> {
  return commas(text).map(part => {
    const m = /^(.+?)\s+(\S+)$/.exec(part);
    return m && columnType(m[2]) ? { name: m[1], type: m[2] } : { name: part, type: "text" };
  });
}

/** One row or more: JSON (an object or a list of them), or name=Tomato, height=40. Quotes keep a comma inside a value. */
export function parseRows(text: string): Array<Record<string, CellInput>> {
  if (/^[[{]/.test(text)) {
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new DatabaseError("That is not readable JSON."); }
    const rows = Array.isArray(data) ? data : [data];
    if (!rows.every(r => r && typeof r === "object" && !Array.isArray(r))) throw new DatabaseError('Rows as JSON look like [{"name": "Tomato"}].');
    return rows as Array<Record<string, CellInput>>;
  }
  const row: Record<string, CellInput> = {};
  for (const part of commas(text)) {
    const at = part.indexOf("=");
    if (at < 1) throw new DatabaseError(`"${part}" needs a column in front of it, like name=Tomato. Put quotes around a value with a comma in it.`);
    const value = part.slice(at + 1).trim();
    const q = /^(["'])([\s\S]*)\1$/.exec(value);
    row[part.slice(0, at).trim()] = q ? q[2].split(q[1] + q[1]).join(q[1]) : value === "" ? null : value;
  }
  return [row];
}

/** "garden.plants" -> both names; "garden" -> no table. */
function target(text: string): { db: string; table: string | null } {
  const at = text.indexOf(".");
  return at < 0 ? { db: text.trim(), table: null } : { db: text.slice(0, at).trim(), table: text.slice(at + 1).trim() };
}

function answer(columns: string[], rows: Cell[][], more: string | null): string {
  if (!rows.length) return "Nothing found.";
  return `${textTable(columns, rows)}${more ? `\n${more}` : ""}`;
}

export class DatabasePlugin extends BasePlugin {
  constructor(definition: PluginDefinition) {
    super(definition);
  }

  describeCapabilities() {
    return {
      commands: ["database", "database list", "database create", "database add", "database show", "database find", "database query", "database change", "database delete", "database undo", "database redo"],
      nouns: ["database", "databases"],
    };
  }

  private read(message: unknown): { verb: string; rest: string } | null {
    const input = (typeof message === "string" ? message : String(message ?? "")).trim();
    for (const [re, verb] of SAID) { const m = re.exec(input); if (m) return { verb, rest: m[1] ?? "" }; }
    const m = COMMAND.exec(input);
    if (!m) return null;
    // "database" alone is the help; "database design is hard" is not a command.
    if (!m[1]) return input.length === m[0].length ? { verb: m[0].toLowerCase() === "databases" ? "list" : "help", rest: "" } : null;
    const verb = m[1].toLowerCase();
    const rest = input.slice(m[0].length).trim();
    // One name (or name.table), then maybe a colon and the rest. "database query is slow, why?" is a sentence.
    if (verb === "list" || verb === "help" ? rest !== "" : !/^[^\s:.]+(\.[^:]+?)?\s*(:[\s\S]*)?$/.test(rest) && rest !== "") return null;
    return { verb, rest };
  }

  override wouldAct(message: unknown): boolean { return this.read(message) !== null; }

  override async onMessage(message: unknown): Promise<unknown> {
    const cmd = this.read(message);
    if (!cmd) return null;
    try { return await this.run(cmd.verb, cmd.rest); } catch (e) {
      if (e instanceof DatabaseError) return e.message;
      throw e;
    }
  }

  private async run(verb: string, rest: string): Promise<string> {
    const store = new Databases();
    if (verb === "help") return USAGE;
    if (verb === "list") {
      const all = store.list();
      const gone = store.deleted();
      const lines: string[] = [];
      for (const d of all) {
        const tables = await store.tables(d.name).catch(() => null);
        lines.push(`${d.name}: ${tables === null ? "cannot be read" : tables.length ? tables.map(t => `${t.name} (${plural(t.rows, "row")})`).join(", ") : "no tables yet"}`);
      }
      if (!all.length) lines.push("There are no databases yet. Make one like this: database create garden.plants: name text, height number");
      if (gone.length) lines.push(`Deleted, and undo can bring them back: ${gone.join(", ")}`);
      return lines.join("\n");
    }

    const colon = rest.indexOf(":");
    const { db, table } = target(colon < 0 ? rest : rest.slice(0, colon));
    const body = colon < 0 ? "" : rest.slice(colon + 1).trim();
    if (!db) return USAGE;
    const need = (): string => { if (!table) throw new DatabaseError(`Say which table too, like ${db}.plants.`); return table; };

    switch (verb) {
      case "create": {
        if (!table) return `Made the database ${await store.create(db)}. Give it a table: database create ${db}.things: name text, amount number`;
        await store.createTable(db, table, parseColumns(body));
        const made = (await store.tables(db)).find(t => t.name.toLowerCase() === table.toLowerCase());
        return `Made the table ${made ? describeTable(made) : table} in ${db}.`;
      }
      case "add": {
        const n = await store.insert(db, need(), parseRows(body));
        return `Added ${plural(n, "row")} to ${db}.${table}.`;
      }
      case "show": {
        if (table) {
          const p = await store.rows(db, table, { limit: SHOW_ROWS });
          return p.total ? answer(p.columns, p.rows.map(r => r.values), p.total > p.rows.length ? `The first ${p.rows.length} of ${p.total} rows.` : null) : `${db}.${table} has no rows yet. Its columns: ${p.columns.join(", ")}.`;
        }
        const tables = await store.tables(db);
        return tables.length ? tables.map(describeTable).join("\n") : `${db} has no tables yet.`;
      }
      case "find": {
        if (!body) return `Say what to look for: database find ${db}.${need()}: words`;
        const p = await store.rows(db, need(), { search: body, limit: SHOW_ROWS });
        return answer(p.columns, p.rows.map(r => r.values), p.total > p.rows.length ? `The first ${p.rows.length} of ${p.total} rows found.` : null);
      }
      case "query": {
        const r = await store.query(db, body, SHOW_ROWS);
        return answer(r.columns, r.rows, r.more ? `Only the first ${r.rows.length} rows are shown.` : null);
      }
      case "change": {
        const r = await store.change(db, body, SHOW_ROWS);
        return `Done. ${plural(r.changes, "row")} changed. To take it back: database undo ${db}${r.rows.length ? `\n${textTable(r.columns, r.rows)}` : ""}`;
      }
      case "delete": {
        if (table) await store.dropTable(db, table); else await store.remove(db);
        return `Deleted ${table ? `the table ${table} from ${db}` : `the database ${db}`}. To bring it back: database undo ${db}`;
      }
      case "undo": await store.undo(db); return `Took back the last change to ${db}. To put it back: database redo ${db}`;
      case "redo": await store.redo(db); return `Put the change to ${db} back.`;
      default: return USAGE;
    }
  }
}
