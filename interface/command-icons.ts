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
import { commandGlyph } from '../models && skills/core/bun-commands.js';
import { glyphStrokes } from '../models && skills/core/stroke-glyphs.js';
import type { WritingPiece } from '../models && skills/core/writing-neurons.js';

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
  // The runtime commands: a program going into a chip, the engine's power sign, code turning into bytecode, a memory
  // stick, a call passed between the app and the system, modules joined together.
  chip: ['M7 9h10v10H7z', 'M9.5 9V6.5M14.5 9V6.5M9.5 21.5V19M14.5 21.5V19M4.5 11.5H7M4.5 16.5H7M17 11.5h2.5M17 16.5h2.5', 'M12 2v11', 'M9.8 11l2.2 2.3 2.2-2.3'],
  power: ['M8 6.2a7.5 7.5 0 1 0 8 0', 'M12 3v8.5'],
  convert: ['M7 5L3 9l4 4', 'M10 5l4 4-4 4', 'M14.5 13.5v7M17.5 13.5h3v7h-3z', 'M4 17.5h7', 'M9 15.3l2.2 2.2L9 19.7'],
  ram: ['M2.5 7h19v8.5h-19z', 'M5.5 9.5h3v3.5h-3zM10.5 9.5h3v3.5h-3zM15.5 9.5h3v3.5h-3z', 'M5 15.5V18M8.5 15.5V18M12 15.5V18M15.5 15.5V18M19 15.5V18'],
  syscall: ['M3 4h18v5H3z', 'M3 15h18v5H3z', 'M9 9v6M7.2 13.2L9 15l1.8-1.8', 'M15 15V9M13.2 10.8L15 9l1.8 1.8'],
  modules: ['M9 3h6v5H9z', 'M3 16h6v5H3z', 'M15 16h6v5h-6z', 'M12 8v4', 'M6 16v-4h12v4'],
  // The file commands: a page of ones and zeros, a frame around the part in view, a cursor on a spot, a page with a
  // scroll bar, a magnifier over a one and a zero, a switch between two views, a pencil on a disk.
  bytes: ['M5 3h10l4 4v14H5z', 'M15 3v4h4', 'M8.5 10v4', 'M11.5 10h3v4h-3z', 'M8 16.5h3v2.5H8z', 'M14 16.5V19'],
  viewport: ['M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4', 'M7 9h10M7 12h10M7 15h6'],
  target: ['M12 6a6 6 0 1 0 0.01 0', 'M12 2.5V8M12 16v5.5M2.5 12H8M16 12h5.5', 'M12 12h0.01'],
  scroll: ['M4 3h11v18H4z', 'M7 8h5M7 12h5M7 16h5', 'M19.5 4v16', 'M17.5 6l2-2 2 2M17.5 18l2 2 2-2'],
  bytefind: ['M10.5 3a7.5 7.5 0 1 0 0.01 0', 'M16 16l5 5', 'M7.8 8v5', 'M10.8 8h3v5h-3z'],
  toggle: ['M8 6h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 6z', 'M16 8.5a2.5 2.5 0 1 0 0.01 0', 'M8 9v4', 'M8 20h8M14 18l2 2-2 2'],
  disk: ['M20 10V7l-3.5-3.5H4V20h6', 'M7.5 3.5V8h7V3.5', 'M12.5 20.5l.7-3 6.3-6.3 2.3 2.3-6.3 6.3z'],
  // Terminal commands (core/shell-icons.ts): one picture for each program that has nothing like it above.
  pagetop: ['M5 3h14v18H5z', 'M8 7h8M8 10h8', 'M8 14.5h0.01M12 14.5h0.01M16 14.5h0.01'],
  pageend: ['M5 3h14v18H5z', 'M8 14h8M8 17h8', 'M8 9.5h0.01M12 9.5h0.01M16 9.5h0.01'],
  trash: ['M4 6.5h16', 'M9 6.5V4h6v2.5', 'M6 6.5l1 14h10l1-14', 'M10 10.5v6M14 10.5v6'],
  copy: ['M8 8h12v13H8z', 'M5 16H4V3h12v2'],
  move: ['M3 5h7v14H3z', 'M13 12h8M17.5 8.5L21 12l-3.5 3.5'],
  split: ['M3 12h6', 'M9 12c4 0 4-6 8-6h4M18.5 3.5L21 6l-2.5 2.5', 'M9 12c4 0 4 6 8 6h4M18.5 15.5L21 18l-2.5 2.5'],
  columns: ['M3 4h18v16H3z', 'M9 4v16M15 4v16', 'M3 9h18'],
  sort: ['M4 6h5M4 11h8M4 16h11', 'M19 4v15M16.5 16.5L19 19l2.5-2.5'],
  scissors: ['M6 4a2.5 2.5 0 1 0 0.01 0', 'M6 15a2.5 2.5 0 1 0 0.01 0', 'M8 8l12 9M8 16l12-9'],
  swap: ['M4 8h15M15.5 4.5L19 8l-3.5 3.5', 'M20 16H5M8.5 12.5L5 16l3.5 3.5'],
  count: ['M9 4L7 20M17 4l-2 16', 'M4 9h16M4 15h16'],
  compare: ['M3 4h7.5v16H3zM13.5 4H21v16h-7.5z', 'M5 9h3.5M15.5 9H19M17.2 7.3v3.4'],
  braces: ['M9 4C5 4 7.5 11 4.5 12 7.5 13 5 20 9 20', 'M15 4c4 0 1.5 7 4.5 8-3 1-.5 8-4.5 8', 'M12 10v.01M12 14v.01'],
  box: ['M4 9h16v11H4z', 'M4 9l3-5h10l3 5', 'M10 9v4h4V9'],
  sync: ['M4.5 10A8 8 0 0 1 19 8.500M19.5 4v4.800h-4.8', 'M19.5 14A8 8 0 0 1 5 15.500M4.5 20v-4.800h4.8'],
  signal: ['M3 9.500a13 13 0 0 1 18 0', 'M6 13a8.5 8.5 0 0 1 12 0', 'M9 16.500a4 4 0 0 1 6 0', 'M12 20h0.01'],
  merge: ['M6 3a2 2 0 1 0 0.01 0', 'M6 17a2 2 0 1 0 0.01 0', 'M18 10a2 2 0 1 0 0.01 0', 'M6 7v10', 'M6 7c0 4 5 5 10 5'],
  bun: ['M3 14c0-6 4-9 9-9s9 3 9 9c0 3.5-4 5-9 5s-9-1.5-9-5z', 'M8 9.500c1-1 2.2-1.6 3.5-1.7', 'M9 13.500h0.01M15 13.500h0.01', 'M10.7 15.300a1.8 1.8 0 0 0 2.6 0'],
  hex: ['M12 3l8 4.500v9L12 21l-8-4.500v-9z', 'M9 15V9.500l6 5V9'],
  snake: ['M17 6.500A3 3 0 0 0 14 4H9.500a3.5 3.5 0 0 0 0 7H15a4.3 4.3 0 0 1 0 8.500H5', 'M17 6.500h3M14 7h0.01'],
  crate: ['M4 5h16v14H4z', 'M4 9h16M4 15h16', 'M7 9l10 6'],
  cup: ['M5 10h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z', 'M16 11.500h2a2.3 2.3 0 0 1 0 4.500h-2', 'M8.5 7c0-1.5 1.5-1.5 1.5-3M12.5 7c0-1.5 1.5-1.5 1.5-3'],
  shield: ['M12 3l8 3v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6z', 'M12 8v5M12 16h0.01'],
  lock: ['M5 11h14v10H5z', 'M8 11V7.500a4 4 0 0 1 8 0V11', 'M12 15v2.5'],
  person: ['M12 3.500a4 4 0 1 0 0.01 0', 'M4.5 20.500c0-4.5 3.3-7 7.5-7s7.5 2.5 7.5 7'],
  pulse: ['M2.5 12.500H7l2.5-7 4.5 13 2.5-6h5'],
  drive: ['M5.5 5h13L21 13v6H3v-6z', 'M3 13h18', 'M7 16h4M17 16h0.01'],
  screen: ['M3 4h18v12H3z', 'M12 16v4M8 20h8'],
  calendar: ['M4 5h16v15H4z', 'M4 9.500h16', 'M8 3v4M16 3v4', 'M8 13h0.01M12 13h0.01M16 13h0.01M8 16.500h0.01M12 16.500h0.01'],
  moon: ['M19.5 14.500A8 8 0 1 1 10 4.500a6.5 6.5 0 0 0 9.5 10z'],
  sliders: ['M4 7h7M15 7h5M13 5a2 2 0 1 0 0.01 0', 'M4 16h3M11 16h9M9 14a2 2 0 1 0 0.01 0'],
  containers: ['M3 13h18v7H3z', 'M6 6.500h6V13H6zM12 6.500h6V13h-6z', 'M9 16v1.500M13 16v1.500M17 16v1.5'],
  fingerprint: ['M5 12a7 7 0 0 1 14 0v3', 'M5 16v-1M8 19v-7a4 4 0 0 1 8 0v5', 'M12 12v8.5'],
  film: ['M3 5h18v14H3z', 'M7 5v14M17 5v14', 'M3 9.700h4M3 14.300h4M17 9.700h4M17 14.300h4'],
  camera: ['M3 7.500h4L9 5h6l2 2.500h4V19H3z', 'M12 9.500a3.5 3.5 0 1 0 0.01 0'],
  mic: ['M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z', 'M5.5 11a6.5 6.5 0 0 0 13 0', 'M12 17.500V21M9 21h6'],
  speaker: ['M4 9h4l5-4.500v15L8 15H4z', 'M16 9a4 4 0 0 1 0 6', 'M18.5 6.500a8 8 0 0 1 0 11'],
  // What the AI hears, and the ways to go in a document.
  ear: ['M7 9.500a5 5 0 0 1 10 0c0 4-4 4.500-4 8a3 3 0 0 1-5.500 1.500', 'M9.800 9.700a2.200 2.200 0 0 1 4.400 0c0 1.500-1.700 1.800-2 3.300'],
  arrowup: ['M12 20V4', 'M5.500 10.500L12 4l6.500 6.500'],
  arrowdown: ['M12 4v16', 'M5.500 13.500L12 20l6.500-6.500'],
  arrowleft: ['M20 12H4', 'M10.500 5.500L4 12l6.500 6.500'],
  arrowright: ['M4 12h16', 'M13.500 5.500L20 12l-6.500 6.500'],
  totop: ['M4 4h16', 'M12 21V8', 'M6 14l6-6 6 6'],
  tobottom: ['M4 20h16', 'M12 3v13', 'M6 10l6 6 6-6'],
  mouse: ['M6.5 9a5.5 5.5 0 0 1 11 0v6a5.5 5.5 0 0 1-11 0z', 'M12 6.500v4'],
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

// ---- neurons ----------------------------------------------------------------
//
// Owner, 2026-12-31: "make a icon for each neron and tool". A neuron is a cell: a body with its arms on the left and the bright
// dot where its answer comes out on the right, as in the net skill icon. In the body stands what the neuron is for: the letter
// it writes, or the picture of its command or tool. The body's shape says which kind it is: round for a letter or sign, six
// corners for a byte that is no letter by itself, and a soft square for a command or a tool.

const BODIES = {
  sign: 'M12 3.500a8.500 8.500 0 1 0 0.01 0z',
  byte: 'M12 3.200l7.600 4.400v8.800L12 20.800l-7.600-4.400V7.600z',
  command: 'M7.500 3.500h9a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4z',
};
const ARMS = 'M3.500 12H1M4.700 6.500L2.200 4.700M4.700 17.500l-2.500 1.800', SQUARE_ARMS = 'M3.500 12H1M3.500 7.500L1.200 6M3.500 16.500L1.200 18';
/** Signs that have no shape of their own. */
const SIGN_PATHS: Record<string, string> = {
  space: 'M8 12v3h8v-3', 'new-line': 'M16 8v5H8.500M11 10.500L8.500 13l2.500 2.500', tab: 'M7.500 12h7M12 9.500l2.500 2.500-2.500 2.500M16.500 9v6',
};

const round2 = (n: number): number => Math.round(n * 100) / 100;
/** Hand-drawn characters (stroke-glyphs.ts) side by side, in the middle of the body. */
function letters(text: string, scale: number): string {
  const step = 5.2 * scale, left = 12 - ((text.length - 1) * step + 4 * scale) / 2;
  // Capitals stand on 0 to 6 of the drawing's grid, and letters that hang under the line reach 8.
  const middle = /[gjpqy,;|@Q()[\]_]/.test(text) ? 4 : 3;
  return [...text].map((ch, i) => glyphStrokes(ch).map((s) => {
    const at = s.map(([x, y]) => `${round2(left + i * step + x * scale)} ${round2(12 + (y - middle) * scale)}`);
    return `M${at.join('L')}${at.length === 1 ? 'h0.01' : ''}`;
  }).join('')).join('');
}

function neuron(kind: keyof typeof BODIES, inside: string, size: number): string {
  return `<svg class="nc-neuron" data-kind="${kind}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">`
    + `<path d="${BODIES[kind]}" fill="currentColor" fill-opacity="0.08"/><path d="${kind === 'command' ? SQUARE_ARMS : ARMS}"/>${inside}<circle cx="21.6" cy="12" r="1.5" fill="#fff" stroke="none"/></svg>`;
}

/** The neuron of a command or a tool, by the command's name. */
export function toolNeuronSvg(name: string, size = 44): string {
  const g = commandGlyph(name), badge = g.badge ? GLYPH_BADGES[g.badge] : null, base = paths(GLYPH_BASES[g.base] ?? GLYPH_BASES.command, 'nc-glyph-base');
  // Half the size of the plain icon; the badge moves out of the picture's corner, where at this size it would hide it.
  const shift = badge ? 6.1 : 6.6, scale = badge ? 0.42 : 0.45;
  return neuron('command', `<g transform="translate(${shift} ${shift - (badge ? 0.6 : 0)}) scale(${scale})" stroke-width="2.200">${base}</g>`
    + (badge ? `<g transform="translate(4.900 4.900) scale(0.620)" stroke-width="1.900">${paths(badge, 'nc-glyph-badge')}</g>` : ''), size);
}

/** The neuron of one piece of writing (core/writing-neurons.ts). */
export function writingNeuronSvg(piece: WritingPiece, size = 44): string {
  if (piece.kind === 'command') return toolNeuronSvg(piece.key, size);
  if (piece.kind === 'byte') return neuron('byte', `<path d="${letters(piece.bytes[0].toString(16).toUpperCase().padStart(2, '0'), 1.05)}"/>`, size);
  return neuron('sign', `<path stroke-width="1.400" d="${SIGN_PATHS[piece.key] ?? letters(piece.key, 1.4)}"/>`, size);
}

/** The neurons every mesh has: a 0 and a 1 in, a 0 and a 1 out, and the clocks that say when. */
export function doorNeuronSvg(what: '0' | '1' | 'clock', way: 'in' | 'out', size = 44): string {
  const inside = what === 'clock' ? 'M12 6.500a3.800 3.800 0 1 0 0.01 0M12 8.300v2l1.300.8' : letters(what, 1.1).replace(/(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/g, (_m, x, y) => `${x} ${round2(Number(y) - 1.8)}`);
  return neuron('sign', `<path d="${inside}"/><path d="M9 17h6${way === 'in' ? 'M10.800 15.300L9 17l1.800 1.700' : 'M13.200 15.300L15 17l-1.800 1.700'}"/>`, size);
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
