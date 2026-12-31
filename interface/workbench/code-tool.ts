/**
 * The `code` agent tool: the code files (code-files.ts) for a model that can call tools, with fields instead of the chat
 * commands of plugins/code.ts. Offered only while the Code plugin is switched on. Running answers that it is switched
 * off until the owner turns it on; the tool has no way to.
 */
import { CodeError, CodeFiles, describeRun, runCode } from './code-files.js';
import { guarded, type AgentTool } from './agent-tools.js';

const ACTIONS = ['list', 'read', 'save', 'run', 'delete', 'undo'] as const;

export function codeTools(deps: { files?: () => CodeFiles } = {}): AgentTool[] {
  return [{
    name: 'code', permission: 'code',
    description: 'Write code files and run them. The person sees the same files on their Code page. list: every file. read, save, delete, undo: one file (undo takes its last change back). ' +
      'run: a saved file by name, or code you give with a language and do not keep. It runs JavaScript, TypeScript, Python and shell in a sandbox: no network, no files but these, 30 seconds.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: [...ACTIONS] },
        name: { type: 'string', description: 'The file, like hello.py. For everything but list' },
        code: { type: 'string', description: 'For save: the whole file. For run: code to run without keeping it' },
        language: { type: 'string', enum: ['javascript', 'typescript', 'python', 'shell'], description: 'For run without a name' },
        input: { type: 'string', description: 'For run: what the program reads on standard input' },
      },
      required: ['action'],
    },
    async run(a, ctx) {
      const action = String(a.action ?? ''), name = String(a.name ?? '').trim(), language = String(a.language ?? '').trim();
      const code = typeof a.code === 'string' ? a.code : undefined;
      if (!(ACTIONS as readonly string[]).includes(action)) return `[not done] action is one of: ${ACTIONS.join(', ')}.`;
      if (action !== 'list' && !name && !(action === 'run' && language && code !== undefined)) return `[not done] ${action === 'run' ? 'Give the name of a file, or a language and code.' : 'Say which file.'}`;
      if (action === 'save' && code === undefined) return '[not done] Give the code to save.';
      return guarded(ctx, { tool: 'code', target: `${action}${name || language ? ` ${name || language}` : ''}`, input: code === undefined ? {} : { code: code.slice(0, 600) } }, async () => {
        const files = deps.files?.() ?? new CodeFiles();
        try {
          switch (action) {
            case 'list': return files.list().map(f => `${f.name} (${f.bytes} bytes)`).join('\n') || 'There are no code files yet.';
            case 'read': return files.read(name);
            case 'save': return `Saved ${files.save(name, code ?? '')}.`;
            case 'run': return describeRun(await runCode({ name: name || undefined, language, text: code, input: a.input === undefined ? undefined : String(a.input) }, { files }));
            case 'delete': files.remove(name); return 'Deleted. undo brings it back.';
            default: files.undo(name); return 'Took back the last change.';
          }
        } catch (e) {
          if (e instanceof CodeError) return `[not done] ${e.message}`;
          throw e;
        }
      });
    },
  }];
}
