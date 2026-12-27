/**
 * The net skill icon (Zach, Dec 26: "Make net skill icon"): one drawing for every net skill, wherever they are listed.
 *
 * What it shows is what a net skill is: a small network of its own (two neurons, their connections, a soft body round
 * them) whose answer comes out at one bright neuron on the edge, the place where it joins the big network. Same family
 * as the chat icons (chat-icons.ts): a silver line, broken once, with the bright dot in the break. No colour.
 *
 *   on          the answer neuron is lit
 *   connected   lit, and a connection runs out of it (its answers go into Kimi)
 *   off         the answer neuron is hollow (switched off, or its setting is off)
 *
 * The break is part of the drawing, not a mask, so the same markup also works as a file and repeated on one page.
 * Node built-ins and this repository's own modules only.
 */
export type NetSkillIconState = 'on' | 'connected' | 'off';

const BODY = 'M18.21 8.96A8.2 8.2 0 1 0 18.21 15.04';
const NEURONS = [[7.6, 8.8], [7.6, 15.2]];
const WIRES = 'M9.23 9.27L15.3 11M9.23 14.73L15.3 13';
/** Where the answer comes out. */
const DOT = [18.8, 12];

/** The icon as SVG markup, in the colour of the text around it. Decoration: the name beside it says what it is. */
export function netSkillIcon(size = 24, state: NetSkillIconState = 'on'): string {
  const dot = state === 'off'
    ? `<circle cx="${DOT[0]}" cy="${DOT[1]}" r="1.3"/>`
    : `<circle cx="${DOT[0]}" cy="${DOT[1]}" r="1.9" fill="#fff" stroke="none"/>`;
  return `<svg class="nc-net-skill" data-state="${state}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">`
    + `<path d="${BODY}" fill="currentColor" fill-opacity="0.13"/><path d="${WIRES}"/>`
    + NEURONS.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.7"/>`).join('')
    + (state === 'connected' ? '<path d="M21.6 12H23.2"/>' : '')
    + dot + '</svg>';
}
