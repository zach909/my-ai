/**
 * How the agent tool loop talks to the model about tools: the list of tools it is given, and reading back which tool it
 * chose.
 *
 * The format is the one the open model was trained on (Qwen3's function calling, which Kimi's models also follow):
 * the tools are listed as JSON signatures between <tools></tools> in the system turn, the model answers a call as
 *
 *   <tool_call>
 *   {"name": "read_file", "arguments": {"path": "README.md"}}
 *   </tool_call>
 *
 * and what the tool gave back goes in as a tool turn (chat-format.ts writes it as <tool_response>...</tool_response>).
 * Using the trained format, rather than one invented here, is what lets a small model call tools at all.
 *
 * Reading the reply is forgiving, because a small model is not tidy: a call without its closing marker, JSON with a
 * trailing comma, "parameters" instead of "arguments", or (for a model whose markers are dropped) a reply that is
 * nothing but one call object all still count. Anything that is not a well-formed call stays text.
 */
import type { ToolCall } from '../../models && skills/core/open-model/chat-format.js';
import { commandIoOn, commandList } from '../../models && skills/core/open-model/command-io.js';

/** A JSON-schema object describing a tool's arguments. Only the parts the model reads are typed. */
export interface ParamSchema {
  type: 'object';
  properties: Record<string, { type: string; description?: string; enum?: string[]; items?: unknown }>;
  required?: string[];
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: ParamSchema;
}

/** The system-turn block that offers the tools, worded as the model's training data words it. */
export function toolsPrompt(specs: ToolSpec[]): string {
  if (!specs.length) return '';
  // In command code (core/open-model/command-io.ts) a tool is a command, listed the way it is written.
  if (commandIoOn()) return commandList(specs);
  const lines = specs.map(s => JSON.stringify({ type: 'function', function: { name: s.name, description: s.description, parameters: s.parameters } }));
  return [
    '# Tools',
    '',
    'You may call one or more functions to assist with the user query.',
    '',
    'You are provided with function signatures within <tools></tools> XML tags:',
    '<tools>',
    ...lines,
    '</tools>',
    '',
    'For each function call, return a json object with function name and arguments within <tool_call></tool_call> XML tags:',
    '<tool_call>',
    '{"name": <function-name>, "arguments": <args-json-object>}',
    '</tool_call>',
  ].join('\n');
}

/** Parse JSON a small model wrote: as is, then without trailing commas, then the first balanced {...} in it. */
export function looseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const tries = [t, t.replace(/,\s*([}\]])/g, '$1')];
  const obj = firstObject(t);
  if (obj) tries.push(obj, obj.replace(/,\s*([}\]])/g, '$1'));
  for (const s of tries) {
    try { return JSON.parse(s); } catch { /* next */ }
  }
  return undefined;
}

/** The first balanced {...} in text, skipping braces inside strings. */
export function firstObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/** A parsed value as a call, or null when it does not look like one. */
function asCall(v: unknown, known?: Set<string>): ToolCall | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const fn = o.function && typeof o.function === 'object' ? o.function as Record<string, unknown> : null;
  const name = typeof o.name === 'string' ? o.name : typeof fn?.name === 'string' ? fn.name : null;
  if (!name || (known && !known.has(name) && !known.has(name.trim()))) return known ? null : (name ? { name, arguments: {} } : null);
  let args: unknown = o.arguments ?? o.parameters ?? o.args ?? o.input ?? fn?.arguments ?? {};
  if (typeof args === 'string') args = looseJson(args) ?? { value: args };
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = {};
  return { name: name.trim(), arguments: args };
}

export interface ParsedReply {
  /** The reply with every tool call taken out. */
  text: string;
  calls: ToolCall[];
  /** Call blocks that were there but could not be read (they go back to the model as an error). */
  broken: string[];
}

/**
 * The tool calls in a reply. `known` is the names of the tools offered: a bare JSON reply counts as a call only if it
 * names one of them (inside the markers, any name counts, so the loop can tell the model that tool does not exist).
 */
export function parseToolCalls(reply: string, known?: Iterable<string>): ParsedReply {
  const names = known ? new Set(known) : undefined;
  const calls: ToolCall[] = [];
  const broken: string[] = [];
  let text = String(reply ?? '');
  const block = /<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/g;
  if (text.includes('<tool_call>')) {
    text = text.replace(block, (_, inner: string) => {
      const c = asCall(looseJson(inner));
      if (c) calls.push(c); else if (inner.trim()) broken.push(inner.trim().slice(0, 300));
      return '';
    });
    return { text: text.replace(/<\/tool_call>/g, '').trim(), calls, broken };
  }
  // No markers: a model whose markers were dropped (or that skipped them) may still answer with only call objects.
  const trimmed = text.trim();
  if (names && /^(```(?:json)?\s*)?[[{]/.test(trimmed)) {
    const v = looseJson(trimmed);
    const list = Array.isArray(v) ? v : [v];
    const parsed = list.map(x => asCall(x, names));
    if (parsed.length && parsed.every(Boolean)) return { text: '', calls: parsed as ToolCall[], broken };
    // A JSON object at the start followed by prose: take the object only if it names a known tool.
    const first = firstObject(trimmed);
    if (first && trimmed.startsWith(first.slice(0, 1))) {
      const c = asCall(looseJson(first), names);
      if (c) return { text: trimmed.slice(trimmed.indexOf(first) + first.length).trim(), calls: [c], broken };
    }
  }
  return { text: trimmed, calls, broken };
}

/** Check a call's arguments against the tool's schema: required fields present, simple types right. Returns the problem, or null. */
export function checkArgs(spec: ToolSpec, args: unknown): string | null {
  const a = (args && typeof args === 'object' && !Array.isArray(args) ? args : {}) as Record<string, unknown>;
  for (const r of spec.parameters.required ?? []) {
    if (a[r] === undefined || a[r] === null || a[r] === '') return `"${r}" is required.`;
  }
  for (const [k, v] of Object.entries(a)) {
    const p = spec.parameters.properties[k];
    if (!p) continue;
    const ok = p.type === 'string' ? typeof v === 'string'
      : p.type === 'number' || p.type === 'integer' ? typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))
      : p.type === 'boolean' ? typeof v === 'boolean' || v === 'true' || v === 'false'
      : p.type === 'array' ? Array.isArray(v)
      : p.type === 'object' ? !!v && typeof v === 'object'
      : true;
    if (!ok) return `"${k}" should be a ${p.type}.`;
    if (p.enum && typeof v === 'string' && !p.enum.includes(v)) return `"${k}" must be one of ${p.enum.join(', ')}.`;
  }
  return null;
}
