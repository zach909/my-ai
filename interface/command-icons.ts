/**
 * Drawn icons for the commands the AI runs (owner, Dec 19: "make icons for comands"), shown beside each command
 * in the thinking pop-ups (ncThinkCommands in chat-kit.ts). Thin silver line drawings in the same style as the
 * thinking icon (no colour, per the no-orange palette): a base picture for what the command works on (a file, the
 * shell, the web, memory, a plugin...) and, where it helps, a small badge for what it does to it (add, remove,
 * look, run, stop...). Which base and badge a command gets is decided in core/bun-commands.ts (commandGlyph), so
 * every agent tool has a picture of its own and an unknown command still gets the nearest one.
 *
 * The page side (part of CHAT_KIT_CLIENT_JS): ncCmdIcon(glyph, size) -> an <svg>, glyph = { base, badge }.
 * Node built-ins and this repository's own modules only.
 */

/** 24x24 line drawings, one per base. Each is a list of SVG path `d` strings (circles written as arcs). */
export const GLYPH_BASES: Record<string, string[]> = {
  doc: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6', 'M9 16h4'],
  database: ['M5 6.5c0-3.3 14-3.3 14 0s-14 3.3-14 0', 'M5 6.5v11c0 3.3 14 3.3 14 0v-11', 'M5 12c0 3.3 14 3.3 14 0'],
  folder: ['M3 6.5h6l2 2h10V19H3z'],
  pencil: ['M4 20l1-4L16 5l3 3L8 19z', 'M14 7l3 3'],
  terminal: ['M3 5h18v14H3z', 'M7 10l3 2.5L7 15', 'M12 15h5'],
  globe: ['M12 4a8 8 0 1 0 0.01 0', 'M4 12h16', 'M12 4c3.2 3.2 3.2 12.8 0 16', 'M12 4c-3.2 3.2-3.2 12.8 0 16'],
  link: ['M10 14l4-4', 'M8.5 11.5l-2 2a3 3 0 0 0 4.2 4.2l2-2', 'M15.5 12.5l2-2a3 3 0 0 0-4.2-4.2l-2 2'],
  checklist: ['M10 6h10', 'M10 12h10', 'M10 18h10', 'M4 6l1.3 1.3L7.5 5', 'M4 12l1.3 1.3L7.5 11', 'M4.5 18h2'],
  brain: ['M12 5.5a3 3 0 0 0-5.3 1.4A3 3 0 0 0 4.8 12a3 3 0 0 0 2 4.9A3 3 0 0 0 12 18.5z', 'M12 5.5a3 3 0 0 1 5.3 1.4 3 3 0 0 1 1.9 5.1 3 3 0 0 1-2 4.9 3 3 0 0 1-5.2 1.6', 'M12 5.5v13'],
  robot: ['M5 9h14v10H5z', 'M12 5v4', 'M12 4.2a0.8 0.8 0 1 0 0.01 0', 'M9 13.5v1', 'M15 13.5v1', 'M2.5 13v2', 'M21.5 13v2'],
  puzzle: ['M5 8h3.5a2 2 0 1 1 4 0H16v3.5a2 2 0 1 1 0 4V19H5z'],
  wrench: ['M14.5 4.5a4.5 4.5 0 0 0 5 5.6l-9 9a2.1 2.1 0 0 1-3-3l9-9a4.5 4.5 0 0 0-2-2.6z'],
  clock: ['M12 4a8 8 0 1 0 0.01 0', 'M12 7.5V12l3 2'],
  flag: ['M6 21V4', 'M6 4h11l-2.5 4L17 12H6'],
  bolt: ['M13.5 3L5.5 13.5h6L10.5 21l8-10.5h-6z'],
  plug: ['M9 3v5', 'M15 3v5', 'M6.5 8h11v3a5.5 5.5 0 0 1-11 0z', 'M12 16.5V21'],
  window: ['M3 5h18v14H3z', 'M3 9h18', 'M5.5 7h0.01', 'M7.5 7h0.01'],
  // The browser (the extension's tools): the same mark as its toolbar icon, a window with the ring inside.
  browser: ['M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M3 8.5h18', 'M5.8 6.3h0.01', 'M8 6.3h0.01', 'M10 11.2a2.9 2.9 0 1 0 0.01 0'],
  grid: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  stack: ['M3 8.5l9-4.5 9 4.5-9 4.5z', 'M3 12.5l9 4.5 9-4.5', 'M3 16.5l9 4.5 9-4.5'],
  image: ['M3 5h18v14H3z', 'M3 17l5-5 4 4 3-3 6 6', 'M15.5 8.5a1.5 1.5 0 1 0 0.01 0'],
  brush: ['M18.5 3.5l2 2-9 9-2-2z', 'M9.5 12.5c-3 0-4 2-4 4s-1 3-2.5 3.5c3 1 7.5 0 7.5-4z'],
  key: ['M8 11a4 4 0 1 0 0.01 0', 'M11 12.5l9-9', 'M16.5 7l2.5 2.5', 'M14 9.5l2 2'],
  smile: ['M12 4a8 8 0 1 0 0.01 0', 'M8.5 14a4 4 0 0 0 7 0', 'M9 9.5h0.01', 'M15 9.5h0.01'],
  reply: ['M10 6l-6 5.5 6 5.5', 'M4 11.5h9a7 7 0 0 1 7 7v1'],
  plane: ['M21 3L3 10.5l7 3 3 7.5z', 'M21 3L10 13.5'],
  chat: ['M4 5h16v11H9l-5 4z'],
  bulb: ['M9 18h6', 'M10 21h4', 'M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3z'],
  book: ['M4 5.5C6.5 4 9.5 4 12 5.5v14c-2.5-1.5-5.5-1.5-8 0z', 'M12 5.5c2.5-1.5 5.5-1.5 8 0v14c-2.5-1.5-5.5-1.5-8 0'],
  cube: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M4 7.5l8 4.5 8-4.5', 'M12 12v9'],
  broom: ['M19 3l-7.5 7.5', 'M9 10l5 5-3.5 6L3 13.5z', 'M6.5 15.5L5 17'],
  pin: ['M9 3.5h6l-1 6 3 3H7l3-3z', 'M12 12.5V21'],
  zip: ['M6 3h12v18H6z', 'M12 3v2', 'M12 6v2', 'M12 9v2', 'M10.5 12.5h3v3h-3z'],
  note: ['M9 18V5l11-2v13', 'M6.5 18a2.5 2.5 0 1 0 0.01 0', 'M17.5 16a2.5 2.5 0 1 0 0.01 0'],
  magnifier: ['M10.5 4a6.5 6.5 0 1 0 0.01 0', 'M15.5 15.5L21 21'],
  play: ['M7 4.5v15l12-7.5z'],
  hammer: ['M13 5l6 6', 'M10.5 7.5l4-4 2 2-4 4', 'M12.5 9.5L4 18l2 2 8.5-8.5'],
  flask: ['M9 3h6', 'M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3', 'M7 15h10'],
  branch: ['M7 4v16', 'M17 4a2 2 0 1 0 0.01 0', 'M17 8c0 5-10 3-10 9'],
  download: ['M12 4v11', 'M7.5 10.5L12 15l4.5-4.5', 'M5 19.5h14'],
  gear: ['M12 9a3 3 0 1 0 0.01 0', 'M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8'],
  bell: ['M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z', 'M10 20.5a2 2 0 0 0 4 0'],
  map: ['M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z', 'M9 4v14', 'M15 6v14'],
  command: ['M6 8l5 4-5 4', 'M13 17h5'],
};

/** Small badges drawn in the bottom-right corner, over a dark disc: what the command does. */
export const GLYPH_BADGES: Record<string, string[]> = {
  plus: ['M18 15v6', 'M15 18h6'],
  minus: ['M15 18h6'],
  x: ['M15.8 15.8l4.4 4.4', 'M20.2 15.8l-4.4 4.4'],
  check: ['M15.2 18.2l1.9 1.9 3.6-3.8'],
  play: ['M16.3 15.3v5.4l4.4-2.7z'],
  stop: ['M15.8 15.8h4.4v4.4h-4.4z'],
  eye: ['M14.8 18c1.8-2.6 4.6-2.6 6.4 0-1.8 2.6-4.6 2.6-6.4 0z', 'M18 17.6v0.8'],
  find: ['M17.3 15.2a2.1 2.1 0 1 0 0.01 0', 'M18.9 19.1l2 2'],
  out: ['M15.5 20.5l5-5', 'M17 15.5h3.5V19'],
  save: ['M18 15v5', 'M15.8 18l2.2 2.3 2.2-2.3'],
  star: ['M18 14.8l1 2.1 2.2.3-1.6 1.6.4 2.2-2-1.1-2 1.1.4-2.2-1.6-1.6 2.2-.3z'],
  click: ['M15.8 15l5 2.2-2.1.9-.9 2.2z'],
  type: ['M15.6 15.8h4.8', 'M18 15.8v4.6'],
  keys: ['M15.2 15.8h5.6v4.4h-5.6z', 'M17 18.4h2'],
  updown: ['M16.2 17l1.8-1.8 1.8 1.8', 'M16.2 19l1.8 1.8 1.8-1.8'],
  choose: ['M15.6 16.8l2.4 2.6 2.4-2.6'],
  form: ['M15.2 15.6h5.6v1.6h-5.6z', 'M15.2 18.8h5.6v1.6h-5.6z'],
  up: ['M18 20.8v-5.4', 'M15.8 17.5l2.2-2.2 2.2 2.2'],
  next: ['M15.2 18h5.4', 'M18.4 15.8l2.2 2.2-2.2 2.2'],
  wait: ['M18 14.6a3.4 3.4 0 1 0 0.01 0', 'M18 16.4V18l1.2.8'],
  person: ['M18 14.9a1.3 1.3 0 1 0 0.01 0', 'M15.5 20.8c.3-3 4.7-3 5 0'],
  camera: ['M15 16.4h1.4l.7-1h1.8l.7 1H21v4.2h-6z', 'M18 17.4a1 1 0 1 0 0.01 0'],
  tabs: ['M15.2 17h4.2v3.8h-4.2z', 'M17 17v-1.8h4.2V19h-1.8'],
  swap: ['M15.4 16.6h5l-1.5-1.5', 'M20.6 19.4h-5l1.5 1.5'],
  table: ['M15.2 15.4h5.6v5.2h-5.6z', 'M15.2 18h5.6', 'M18 15.4v5.2'],
  chain: ['M17.2 18.8l1.6-1.6', 'M16.8 17.6l-.9.9a1.1 1.1 0 0 0 1.6 1.6l.9-.9', 'M19.2 18.4l.9-.9a1.1 1.1 0 0 0-1.6-1.6l-.9.9'],
  code: ['M16.8 15.8L14.8 18l2 2.2', 'M19.2 15.8l2 2.2-2 2.2'],
  prompt: ['M15.4 16l1.9 1.9-1.9 1.9', 'M18.6 20.2h2'],
  signal: ['M15.4 20.6v-1.4', 'M18 20.6v-3.2', 'M20.6 20.6v-5.2'],
  size: ['M15.2 17.4v-2.2h2.2', 'M20.8 18.6v2.2h-2.2', 'M15.4 15.4l5.2 5.2'],
  halves: ['M15.2 15.4h5.6v5.2h-5.6z', 'M18 14.6v6.8'],
  record: ['M18 14.6a3.4 3.4 0 1 0 0.01 0', 'M18 17.9v0.2'],
  list: ['M15.5 16h5', 'M15.5 18h5', 'M15.5 20h5'],
};

function paths(list: string[], cls: string): string {
  return list.map((d) => `<path class="${cls}" d="${d}"/>`).join('');
}

/** One command's icon as SVG text (server side; the pages use ncCmdIcon, which draws the same thing). */
export function commandIconSvg(glyph: { base: string; badge?: string | null }, size = 16): string {
  const base = GLYPH_BASES[glyph.base] ?? GLYPH_BASES.command;
  const badge = glyph.badge ? GLYPH_BADGES[glyph.badge] : null;
  return `<svg class="nc-cmd-glyph" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">`
    + paths(base, 'nc-glyph-base')
    + (badge ? `<circle class="nc-glyph-disc" cx="18" cy="18" r="5.2"/>${paths(badge, 'nc-glyph-badge')}` : '')
    + `</svg>`;
}

/** The icons' styles (part of CHAT_KIT_CSS). */
export const COMMAND_ICON_CSS = `
  .nc-cmd-glyph { display: block; color: #e6e6e6; overflow: visible; }
  .nc-cmd-glyph .nc-glyph-disc { fill: #161616; stroke: none; }
  .nc-cmd-glyph .nc-glyph-badge { stroke: #ffffff; stroke-width: 1.5; }
  .nc-cmd.is-running .nc-cmd-glyph { color: #ffffff; filter: drop-shadow(0 0 2px rgba(255,255,255,0.7)); }
  .nc-cmd.is-failed .nc-cmd-glyph .nc-glyph-base { stroke: #ff8a80; }
`;

/** The page side: the same drawings, for ncThinkCommands. */
export const COMMAND_ICON_JS = `
var NC_GLYPH_BASES = ${JSON.stringify(GLYPH_BASES)};
var NC_GLYPH_BADGES = ${JSON.stringify(GLYPH_BADGES)};
function ncCmdIcon(glyph, size) {
  var NS = 'http://www.w3.org/2000/svg';
  glyph = glyph || {};
  var svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'nc-cmd-glyph'); svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size || 16)); svg.setAttribute('height', String(size || 16));
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  function draw(list, cls) { (list || []).forEach(function (d) { var p = document.createElementNS(NS, 'path'); p.setAttribute('class', cls); p.setAttribute('d', d); svg.appendChild(p); }); }
  draw(NC_GLYPH_BASES[glyph.base] || NC_GLYPH_BASES.command, 'nc-glyph-base');
  var badge = glyph.badge && NC_GLYPH_BADGES[glyph.badge];
  if (badge) {
    var disc = document.createElementNS(NS, 'circle');
    disc.setAttribute('class', 'nc-glyph-disc'); disc.setAttribute('cx', '18'); disc.setAttribute('cy', '18'); disc.setAttribute('r', '5.2');
    svg.appendChild(disc);
    draw(badge, 'nc-glyph-badge');
  }
  return svg;
}
`;
