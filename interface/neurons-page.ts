/** The page of the neurons that stand for something (/neurons): each letter, sign, command and tool with its icon, and which ones a text goes through. */
import { WRITING_PIECES } from '../models && skills/core/writing-neurons.js';
import { doorNeuronSvg, toolNeuronSvg, writingNeuronSvg } from './command-icons.js';

export interface NeuronsView {
  /** NEUROCLAW_WRITING_NEURONS=on. */
  on: boolean;
  /** The writing neurons' numbers in the network, in the order of WRITING_PIECES; null when it has none. */
  ids: readonly number[] | null;
  /** How many neurons the network has now. */
  inMesh: number;
  tools: ReadonlyArray<{ plugin: string; tool: string; key: string; neuronId: number; description: string }>;
  channels: ReadonlyArray<{ plugin: string; tool?: string; bit0In: number; bit1In: number }>;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cell = (icon: string, name: string, about: string, id: number | null | undefined, piece?: number): string =>
  `<li class="cell"${piece === undefined ? '' : ` data-piece="${piece}"`} title="${esc(about)}${id == null ? '' : ` (neuron ${id})`}">${icon}<span>${esc(name)}</span></li>`;
const group = (title: string, note: string, cells: string[], open = true): string =>
  `<details class="nc-glass panel"${open ? ' open' : ''}><summary><h2>${esc(title)}</h2><span class="nc-dim note">${cells.length}</span></summary><p class="nc-dim note">${esc(note)}</p><ul class="cells">${cells.join('')}</ul></details>`;

export function neuronsPage(v: NeuronsView): string {
  const pieces = (kind: string): string[] => WRITING_PIECES.flatMap((p, i) => (p.kind === kind
    ? [cell(writingNeuronSvg(p), kind === 'byte' ? String(p.bytes[0]) : p.key.replace('-line', ' line'), p.about, v.ids?.[i], i)] : []));
  const tools = new Map<string, string[]>();
  for (const t of v.tools) (tools.get(t.plugin) ?? tools.set(t.plugin, []).get(t.plugin)!).push(cell(toolNeuronSvg(t.key), t.tool.replace(/_/g, ' '), t.description, t.neuronId));
  const writes = Boolean(v.ids && v.on);
  const state = v.ids && v.on ? `On. The network has ${v.inMesh} neurons, and ${v.ids.length} of them are the letters, signs and commands below.`
    : v.on ? 'Switched on, but the network has no room for them, so it still writes with a 0 and a 1.'
      : 'Off: the network still writes with a 0 and a 1. To switch the letters and commands on, start the app with NEUROCLAW_WRITING_NEURONS=on.';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Neurons</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; background:#0e0e0e; color:#f0f0f0; font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { position:relative; z-index:2; max-width:980px; margin:0 auto; padding:28px 16px 60px; display:grid; grid-template-columns:minmax(0,1fr); gap:14px; }
  h1 { font-size:22px; margin:6px 8px 0; } h2 { font-size:16px; margin:0; display:inline; }
  .panel { padding:20px 22px; border-radius:32px; }
  .note { font-size:13px; line-height:1.5; margin:6px 0 0; }
  summary { cursor:pointer; display:flex; gap:10px; align-items:baseline; border-radius:12px; } summary:focus-visible { outline:2px solid rgba(185,185,185,.8); outline-offset:4px; } summary .note { margin:0; }
  .cells, #way { list-style:none; margin:14px 0 0; padding:0; display:grid; grid-template-columns:repeat(auto-fill,minmax(76px,1fr)); gap:10px 6px; }
  .cell { display:grid; justify-items:center; align-content:start; gap:4px; font-size:12px; line-height:1.25; text-align:center; color:rgba(240,240,240,.72); overflow-wrap:anywhere; }
  .nc-neuron { display:block; color:#d8d8d8; }
  #way { display:flex; flex-wrap:wrap; gap:6px 2px; min-height:44px; }
  #text { width:100%; box-sizing:border-box; font:inherit; font-size:15px; }
</style>
</head>
<body class="nc-soft">
<main>
  <h1>Neurons</h1>
  <section class="nc-glass panel">
    <label for="text"><h2>Say something</h2></label>
    <p class="nc-dim note">These neurons hear it, one after another. Nothing is sent to the network.</p>
    <p><input class="nc-input" id="text" maxlength="200" value="Hello!" autocomplete="off"></p>
    <ul id="way" aria-hidden="true"></ul>
    <p class="nc-dim note" id="count" role="status"></p>
    <p class="nc-dim note">${esc(state)} They are not taught yet, so the network has nothing more to say with them.</p>
  </section>
  ${group('Letters and signs', 'One neuron for each.', pieces('sign'))}
  ${group('Commands', 'What the network hears and says is written in these. One neuron writes the whole beginning of a command, and one its end. With the switch on they take the places of the 0, the 1 and the clock.', pieces('command'))}
  ${[...tools].map(([plugin, cells]) => group(`Tools: ${plugin.replace(/-/g, ' ')}`, 'When one of these fires, that is the network asking for the tool. Risky ones wait for your yes.', cells)).join('\n  ')}
  ${group('Parts of letters', 'Letters such as é and emoji are written in two to four parts, and there is a neuron for each part. So there is nothing it cannot write.', pieces('byte'), false)}
  ${writes ? '' : group('0, 1 and the clock', 'What it writes with now. The clocks say when something is written, and each tool has a 0 and a 1 of its own for what it gives back. With the switch on, the commands above replace them all.', [
    ...(['in', 'out'] as const).flatMap((way, i) => [
      cell(doorNeuronSvg('0', way), `0 ${way}`, `A 0 going ${way}`, i * 2), cell(doorNeuronSvg('1', way), `1 ${way}`, `A 1 going ${way}`, i * 2 + 1),
      cell(doorNeuronSvg('clock', way), `clock ${way}`, `The clock for what goes ${way}`, 4 + i)]),
    ...v.channels.flatMap((c) => (['0', '1'] as const).map((b) => cell(doorNeuronSvg(b, 'in'), `${(c.tool ?? c.plugin).replace(/[-_]/g, ' ')} ${b}`, `What ${c.tool ?? c.plugin} gives back, a ${b}`, b === '0' ? c.bit0In : c.bit1In))),
  ], false)}
</main>
<script>
(function () {
  var icons = {}, box = document.getElementById('text'), way = document.getElementById('way'), count = document.getElementById('count'), asked = 0;
  document.querySelectorAll('[data-piece]').forEach(function (c) { icons[c.getAttribute('data-piece')] = c.querySelector('svg'); });
  function show() {
    var mine = ++asked;
    fetch('/api/writing-neurons?text=' + encodeURIComponent(box.value)).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (j) {
      if (mine !== asked) return;
      way.textContent = '';
      j.pieces.forEach(function (p) { var li = document.createElement('li'); li.appendChild(icons[p].cloneNode(true)); way.appendChild(li); });
      count.textContent = j.steps + ' steps for ' + j.pieces.length + ' neurons. With only a 0 and a 1 it is ' + j.bits + ' steps.';
    }).catch(function () { if (mine === asked) count.textContent = 'That did not work. Is the app still running?'; });
  }
  box.addEventListener('input', show); show();
})();
</script>
</body>
</html>`;
}
