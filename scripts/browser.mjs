#!/usr/bin/env node
/**
 * Your browser, from the command line, an editor or a coding agent: through the NeuroClaw server and its browser
 * extension (browser-extension/, interface/workbench/browser-bridge.ts). Node built-ins only.
 *
 *   node --run browser -- status                      is the extension connected, is the AI ready
 *   node --run browser -- tools                       what the browser tools are
 *   node --run browser -- call read_page              one tool on the tab you are on (or {"tab_id":..} etc. as JSON)
 *   node --run browser -- call click '{"ref":"r12"}'
 *   node --run browser -- run "find the cheapest flight on this page" [--speed fast|normal|deep]
 *                                                  your AI does a whole job in the browser; its steps print as they go
 *   node --run browser -- jobs | stop JOB
 *   node --run browser -- mcp                         a tool server (MCP, over stdin/stdout) so editors and coding agents
 *                                                  can use the browser: add it to them as the command
 *                                                  `node /path/to/my-ai/scripts/browser.mjs mcp`
 *
 * Every action still passes the approval mode and site list you chose in the extension's side panel: from here a click
 * waits for your Allow there just as the AI's own do.
 *
 * The server: NEUROCLAW_SERVER (default http://127.0.0.1:7861). A server with a password: NEUROCLAW_SERVER_AUTH=user:password.
 */
const SERVER = (process.env.NEUROCLAW_SERVER || `http://127.0.0.1:${process.env.NEUROCLAW_WEB_PORT || 7861}`).replace(/\/+$/, '');
const headers = { 'content-type': 'application/json', ...(process.env.NEUROCLAW_SERVER_AUTH ? { authorization: `Basic ${Buffer.from(process.env.NEUROCLAW_SERVER_AUTH).toString('base64')}` } : {}) };

async function api(path, body) {
  let res;
  try {
    res = await fetch(`${SERVER}${path}`, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
  } catch (e) {
    throw new Error(`No NeuroClaw server at ${SERVER} (${e.cause?.code || e.message}). Start it with node --run RSI, or set NEUROCLAW_SERVER.`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The server answered ${res.status}.`);
  return data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runJob(prompt, speed, out) {
  const job = await api('/api/browser/run', { prompt, speed, source: 'cli' });
  let since = 0;
  for (;;) {
    const j = await api(`/api/browser/jobs/${job.id}?since=${since}`);
    for (const e of j.events) { since = Math.max(since, e.at); if (e.kind === 'tool' || e.kind === 'refused') out(`  ${e.kind === 'refused' ? 'x' : '-'} ${e.text}`); }
    if (j.status !== 'running') return j;
    await sleep(800);
  }
}

// ── the MCP tool server ──

async function mcp() {
  const write = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
  const reply = (id, result) => write({ jsonrpc: '2.0', id, result });
  const fail = (id, code, message) => write({ jsonrpc: '2.0', id, error: { code, message } });
  let tools = null;
  const toolList = async () => {
    if (!tools) {
      const { tools: defs } = await api('/api/browser/tools');
      tools = [
        ...defs.map((d) => ({ name: d.name, description: d.description, inputSchema: { type: 'object', properties: d.properties, required: d.required } })),
        { name: 'browser_job', description: 'Give the NeuroClaw AI a whole job to do in the browser (it reads pages and acts, asking the person before actions as they chose). Returns what it did and found.', inputSchema: { type: 'object', properties: { prompt: { type: 'string' }, speed: { type: 'string', enum: ['fast', 'normal', 'deep'] } }, required: ['prompt'] } },
      ];
    }
    return tools;
  };
  const handle = async (m) => {
    if (m.method === 'initialize') return reply(m.id, { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'neuroclaw-browser', version: '0.1.0' }, instructions: 'Tools that read and act in the person\'s own web browser through NeuroClaw. Call read_page first; act on elements by ref. Each action may wait for the person\'s approval in the browser.' });
    if (m.method === 'ping') return reply(m.id, {});
    if (m.method === 'tools/list') { try { return reply(m.id, { tools: await toolList() }); } catch (e) { return fail(m.id, -32000, e.message); } }
    if (m.method === 'tools/call') {
      const name = m.params?.name, args = m.params?.arguments || {};
      try {
        if (name === 'browser_job') {
          const j = await runJob(String(args.prompt || ''), args.speed, () => {});
          return reply(m.id, { content: [{ type: 'text', text: j.answer || `The job ${j.status}.` }], isError: j.status !== 'done' });
        }
        const r = await api('/api/browser/tool', { tool: name, args });
        return reply(m.id, { content: [{ type: 'text', text: r.text }], isError: !r.ok });
      } catch (e) { return reply(m.id, { content: [{ type: 'text', text: e.message }], isError: true }); }
    }
    if (m.id !== undefined && m.id !== null) fail(m.id, -32601, `Unknown method ${m.method}`);
  };
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const lineText = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!lineText) continue;
      let m; try { m = JSON.parse(lineText); } catch { fail(null, -32700, 'Parse error'); continue; }
      void handle(m);
    }
  });
  await new Promise((r) => process.stdin.on('end', r));
}

// ── the commands ──

export async function main(argv, out = (s) => console.log(s)) {
  const [cmd, ...rest] = argv;
  const take = (flag) => { const i = rest.indexOf(flag); if (i < 0) return undefined; const v = rest[i + 1]; rest.splice(i, 2); return v; };
  switch (cmd) {
    case 'status': {
      const s = await api('/api/browser/status');
      out(`Extension: ${s.connected ? `connected (${s.clients.map(c => `${c.browser || 'browser'} ${c.version}`).join(', ')})` : 'not connected (open your browser with the NeuroClaw extension)'}`);
      out(`AI: ${s.model.ready ? `${s.model.name} ready` : `${s.model.state}${s.model.detail ? ` (${s.model.detail})` : ''}`}`);
      out(`Jobs running: ${s.running.length}`);
      return 0;
    }
    case 'tools': { const { tools } = await api('/api/browser/tools'); for (const t of tools) out(`${t.name.padEnd(18)} ${t.description}`); return 0; }
    case 'call': {
      const [tool, json] = rest;
      if (!tool) { out('Usage: browser call TOOL [JSON arguments]'); return 1; }
      let args = {};
      if (json) { try { args = JSON.parse(json); } catch { out('The arguments must be JSON, like {"ref":"r12"}.'); return 1; } }
      const r = await api('/api/browser/tool', { tool, args });
      out(r.text);
      return r.ok ? 0 : 1;
    }
    case 'run': {
      const speed = take('--speed');
      const prompt = rest.join(' ').trim();
      if (!prompt) { out('Usage: browser run "what to do" [--speed fast|normal|deep]'); return 1; }
      const j = await runJob(prompt, speed, out);
      out('');
      out(j.answer || `The job ${j.status}.`);
      return j.status === 'done' ? 0 : 1;
    }
    case 'jobs': { const { jobs } = await api('/api/browser/jobs'); for (const j of jobs) out(`${j.id}  ${j.status.padEnd(8)} ${j.source.padEnd(8)} ${j.prompt.slice(0, 80)}`); return 0; }
    case 'stop': { const r = await api(`/api/browser/jobs/${rest[0]}/stop`, {}); out(r.stopped ? 'Stopped.' : 'That job is not running.'); return r.stopped ? 0 : 1; }
    case 'mcp': await mcp(); return 0;
    default:
      out('Usage: browser status | tools | call TOOL [JSON] | run "prompt" [--speed fast|normal|deep] | jobs | stop JOB | mcp');
      return cmd ? 1 : 0;
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main(process.argv.slice(2)).then((code) => { if (process.argv[2] !== 'mcp') process.exit(code); }, (e) => { console.error(e.message); process.exit(1); });
}
