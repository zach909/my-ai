// Who decides what the AI may do in the browser: the person's approval mode and site list, and the built-in checks.
// Plain ES module, no browser calls, so test/platform/browser-agent.test.mjs runs it under Node.
//
// Modes (the person picks one in the side panel):
//   ask    every action asks first (reading, scrolling, waiting and screenshots never ask)
//   auto   actions run by themselves, but the safety checks still stop to ask: anything that looks like sending,
//          buying, posting, deleting or submitting; a site the AI has not been allowed on; uploading a file; running
//          code in the page; closing a tab the AI did not open
//   read   the AI can only look: every action is refused
//
// Sites: each site (host name) can be "allow" (no first-visit question; in ask mode only risky actions ask), "ask"
// (the default) or "block" (the AI never reads or touches it). Blocked always wins.
//
// Some things are refused in every mode, whatever the person allowed: typing into password, card or code fields
// (page.js refuses them too) and the browser's own pages (chrome://, the web store), which extensions cannot touch.

export const MODES = ['ask', 'auto', 'read'];

/** Tools that only look. They never ask (a blocked site is still refused). */
export const LOOK_TOOLS = new Set(['read_page', 'page_text', 'find', 'screenshot', 'list_tabs', 'extract_table', 'extract_links', 'inspect_dom', 'console_logs', 'network_requests', 'wait', 'wait_for_person', 'switch_tab', 'record_gif']);
/** Actions harmless enough to run in auto mode with no further check, and in ask mode on an allowed site. */
const MILD = new Set(['scroll', 'set_viewport', 'compare_design']);

export const RISKY_WORDS = /\b(buy|purchase|order|checkout|check out|pay|payment|place order|subscribe|donate|transfer|send|post|publish|tweet|reply all|share|submit|delete|remove|erase|destroy|trash|discard|cancel (my )?(subscription|account|order|membership)|unsubscribe|confirm|accept|agree|sign up|sign|book|reserve|install|download|deactivate|close account|wire|withdraw|apply|enroll|merge|deploy)\b/i;

export function hostOf(url) {
  try { const u = new URL(url); return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null; } catch { return null; }
}

/** Pages no extension may touch, or that are the browser's own. */
export function isBrowserPage(url) {
  return !url || /^(chrome|edge|brave|opera|vivaldi|about|devtools|view-source|chrome-extension|moz-extension):/i.test(url) || /^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url);
}

/** The person's setting for a site: the most specific entry wins (mail.example.com before example.com). */
export function sitePolicy(sites, host) {
  if (!host) return 'ask';
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const h = parts.slice(i).join('.');
    if (sites && (sites[h] === 'allow' || sites[h] === 'ask' || sites[h] === 'block')) return sites[h];
  }
  return 'ask';
}

/** Why an action looks risky (sends, buys, deletes ...), or '' when it does not. */
export function riskOf(tool, args = {}, info = null) {
  if (tool === 'upload_file') return 'puts a file from this computer into the page';
  if (tool === 'close_tab' && info && info.ownTab === false) return 'closes a tab NeuroClaw did not open';
  if (!info) return '';
  if (info.download) return 'downloads a file';
  const said = `${info.name || ''} ${tool === 'click' && info.submits ? info.formText || '' : ''}`;
  if (tool === 'click' && RISKY_WORDS.test(said)) return `the button says "${(info.name || '').slice(0, 60)}"`;
  if (tool === 'click' && info.submits) return 'submits a form';
  if ((tool === 'press_key' && /enter/i.test(args.keys || '')) || (tool === 'type' && args.submit)) {
    if (info.inForm && (info.formHasSecret || RISKY_WORDS.test(info.formText || ''))) return 'submits a form';
  }
  if (tool === 'fill_form' && info.formHasSecret) return 'fills a form that has a password or card field';
  return '';
}

/**
 * Decide one command. Returns { decision: 'allow' | 'ask' | 'deny', why, risk }.
 *   tool, args      the command
 *   mode            ask | auto | read
 *   sites           { host: 'allow' | 'ask' | 'block' }
 *   url             the address the action is on (or goes to, for navigate and open_tab)
 *   info            what the element is (page.js describe), when the action is on an element
 *   visited         hosts the AI was already allowed on in this browser (a first visit asks in auto mode)
 */
export function decide({ tool, args = {}, mode = 'ask', sites = {}, url = '', info = null, visited = [] }) {
  const target = tool === 'navigate' || tool === 'open_tab' ? (/^(back|forward|reload)$/i.test(String(args.url || '')) ? url : String(args.url || '')) : url;
  if (target && isBrowserPage(target) && tool !== 'list_tabs' && tool !== 'record_gif') return { decision: 'deny', why: 'Browser pages (settings, extensions, the web store) are off limits to NeuroClaw.' };
  const host = hostOf(target);
  if ((tool === 'navigate' || tool === 'open_tab') && target && !host && !isBrowserPage(target)) return { decision: 'deny', why: 'Only http and https addresses can be opened.' };
  const policy = sitePolicy(sites, host);
  if (policy === 'block') return { decision: 'deny', why: `You blocked NeuroClaw on ${host}.` };
  if (info && (info.password || info.card) && (tool === 'type' || tool === 'fill_form')) return { decision: 'deny', why: 'NeuroClaw never types passwords, card numbers or codes. The person types those.' };
  if (LOOK_TOOLS.has(tool)) return { decision: 'allow', why: 'only looks' };
  if (mode === 'read') return { decision: 'deny', why: 'Read-only mode is on: NeuroClaw can look but not act. Change the mode in the side panel.' };
  if (tool === 'run_js') return { decision: 'ask', why: 'runs code in the page', risk: 'runs code in the page' };
  const risk = riskOf(tool, args, info);
  if (risk) return { decision: 'ask', why: risk, risk };
  const firstVisit = host && policy !== 'allow' && !visited.includes(host);
  if (mode === 'auto') {
    if ((tool === 'navigate' || tool === 'open_tab') && firstVisit) return { decision: 'ask', why: `goes to ${host}, a site NeuroClaw has not been allowed on` };
    return { decision: 'allow', why: 'auto mode, passed the safety checks' };
  }
  // ask mode
  if (policy === 'allow' && (MILD.has(tool) || tool !== 'close_tab')) return { decision: 'allow', why: `you allowed ${host}` };
  if (MILD.has(tool)) return { decision: 'allow', why: 'harmless' };
  return { decision: 'ask', why: 'ask mode: every action asks first' };
}

/** One line for the approval card: what the AI wants to do, in plain words. */
export function summarize(tool, args = {}, info = null, url = '') {
  const what = info ? `${info.role || info.tag} "${String(info.name || '').slice(0, 60)}"` : '';
  const host = hostOf(url) || '';
  switch (tool) {
    case 'click': return info ? `Click ${what} on ${host}` : `Click at ${args.x},${args.y} on ${host}`;
    case 'type': return `Type "${String(args.text || '').slice(0, 80)}" into ${what}${args.submit ? ' and press Enter' : ''}`;
    case 'press_key': return `Press ${args.keys} on ${host}`;
    case 'select_option': return `Choose "${args.value}" in ${what}`;
    case 'fill_form': return `Fill ${Array.isArray(args.fields) ? args.fields.length : 0} field(s) on ${host}`;
    case 'upload_file': return `Upload ${args.file?.name || 'a file'} into ${what}`;
    case 'navigate': return `Go to ${args.url}`;
    case 'open_tab': return `Open ${args.url} in a new tab`;
    case 'close_tab': return `Close tab ${args.tab_id}`;
    default: return `${tool.replace(/_/g, ' ')} on ${host}`;
  }
}
