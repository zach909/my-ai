/**
 * GET /thinking: the rolling thinking view on its own page, full height (core/thinking-stream.ts). Shows the same
 * stream as the panel in a chat turn (ncThinkingRoll, chat-kit.ts), but always on, so the RSI harness's cycles
 * (`node --run rsi:harness`, `node --run RSI`) can be watched as they run, with Kimi's bytes and the zip content before
 * compression. The server adds the shared look (ambient.ts) to it like every other page.
 */
import { CHAT_KIT_CLIENT_JS, CHAT_KIT_CSS } from './chat-kit.js';

export const THINKING_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>NeuroClaw · Thinking</title>
<style>
${CHAT_KIT_CSS}
  body { margin: 0; min-height: 100vh; background: linear-gradient(#0e0e0e, #151515); color: #f0f0f0;
    font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { max-width: 980px; margin: 0 auto; padding: 24px 16px; position: relative; z-index: 1; }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; }
  p.nc-dim { color: rgba(240,240,240,.62); margin: 0 0 14px; font-size: 13px; }
</style></head>
<body class="nc-soft"><main>
<h1>Thinking</h1>
<p class="nc-dim">Command neurons and the commands they issue, Bun commands, zip content before it is compressed, Kimi's bytes through the zip translator, and RSI harness stages, as they happen.</p>
<div id="roll"></div>
</main>
<script>${CHAT_KIT_CLIENT_JS}
document.getElementById('roll').appendChild(ncThinkingRoll({ full: true, open: true, max: 1000 }));
</script>
</body></html>`;
