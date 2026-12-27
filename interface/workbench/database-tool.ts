/**
 * The `database` agent tool: the databases (models && skills/core/databases.ts) for a model that can call tools, with
 * fields instead of the chat commands of plugins/database.ts. Offered only while the Database plugin is switched on.
 */
import { Databases, DatabaseError, textTable, type CellInput } from '../../models && skills/core/databases.js';
import { describeTable, parseColumns } from '../../plugins/database.js';
import { guarded, type AgentTool } from './agent-tools.js';

const ACTIONS = ['list', 'tables', 'query', 'change', 'create', 'add', 'delete', 'undo'] as const;
const SHOW = 50;

export function databaseTools(deps: { store?: () => Databases } = {}): AgentTool[] {
  return [{
    name: 'database', permission: 'database',
    description: 'Keep and look up data in the person\'s own databases (SQLite). list: every database. tables: the tables and columns of one; look before you query. query: read with SQL. ' +
      'change: INSERT, UPDATE, DELETE, CREATE, ALTER or DROP with SQL. create: a table from columns, and the database if it is new. add: rows as objects. delete: a table, or the whole database without one. undo: take the last change back. The database "mapper" is built in and read only: what happened on this computer (timeline), its files, what runs now, and the map (marks).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: [...ACTIONS] },
        database: { type: 'string', description: 'Its name, for everything but list' },
        table: { type: 'string', description: 'For create, add and delete' },
        sql: { type: 'string', description: 'For query and change' },
        columns: { type: 'string', description: 'For create, e.g. "name text, height number, planted date"' },
        rows: { type: 'array', items: { type: 'object' }, description: 'For add, e.g. [{"name": "Tomato", "height": 40}]' },
      },
      required: ['action'],
    },
    async run(a, ctx) {
      const action = String(a.action ?? '');
      const db = String(a.database ?? '').trim();
      const table = String(a.table ?? '').trim();
      const sql = String(a.sql ?? '');
      if (!(ACTIONS as readonly string[]).includes(action)) return `[not done] action is one of: ${ACTIONS.join(', ')}.`;
      if (action !== 'list' && !db) return '[not done] Say which database.';
      if ((action === 'create' || action === 'add') && !table) return '[not done] Say which table.';
      return guarded(ctx, { tool: 'database', target: `${action}${db ? ` ${db}` : ''}${table ? `.${table}` : ''}`, input: { ...(sql ? { sql: sql.slice(0, 600) } : {}) } }, async () => {
        const store = deps.store?.() ?? new Databases();
        try {
          switch (action) {
            case 'list': { const all = store.list(); return all.length ? all.map(d => d.name).join('\n') : 'There are no databases yet.'; }
            case 'tables': return (await store.tables(db)).map(describeTable).join('\n') || 'It has no tables yet.';
            case 'query': {
              const r = await store.query(db, sql, SHOW);
              return r.rows.length ? `${textTable(r.columns, r.rows, 300)}${r.more ? `\nOnly the first ${SHOW} rows are shown.` : ''}` : 'No rows.';
            }
            case 'change': {
              const r = await store.change(db, sql, SHOW);
              return `Done. Rows changed: ${r.changes}.${r.rows.length ? `\n${textTable(r.columns, r.rows, 300)}` : ''}`;
            }
            case 'create': await store.createTable(db, table, parseColumns(String(a.columns ?? ''))); return `Made ${db}.${table}.`;
            case 'add': return `Rows added: ${await store.insert(db, table, rowsOf(a.rows))}.`;
            case 'delete': if (table) await store.dropTable(db, table); else await store.remove(db); return 'Deleted. undo brings it back.';
            default: await store.undo(db); return 'Took back the last change.';
          }
        } catch (e) {
          if (e instanceof DatabaseError) return `[not done] ${e.message}`;
          throw e;
        }
      });
    },
  }];
}

/** The rows as the model sent them: a list, one object, or either of them as JSON text. */
function rowsOf(v: unknown): Array<Record<string, CellInput>> {
  let data = v;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
  const rows = Array.isArray(data) ? data : [data];
  if (!rows.every(r => r && typeof r === 'object' && !Array.isArray(r))) throw new DatabaseError('rows is a list of objects, like [{"name": "Tomato"}].');
  return rows as Array<Record<string, CellInput>>;
}
