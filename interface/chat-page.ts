/** The chat page: the app's home at `/`, and the look every other page follows (AGENTS.md, VISUAL STYLE). */
import { TEAM_MODE_CLIENT_JS, TEAM_MODE_CSS, TEAM_MODE_HTML, TEAM_MODE_NOTE_HTML } from './team-mode-picker.js';
import { CHAT_KIT_CLIENT_JS, CHAT_KIT_CSS } from './chat-kit.js';
import { CHAT_LIST_BANNER_HTML, CHAT_LIST_CLIENT_JS, CHAT_LIST_CSS, CHAT_LIST_HEADER_HTML, CHAT_LIST_HTML } from './chat-list.js';
import { LIVE_SCREEN_BUTTON_JS, LIVE_SCREEN_CLIENT_JS, LIVE_STREAM_CLIENT_JS, SHARE_CLIENT_JS, SHARE_CSS } from './screen-page.js';
import { CODE_PANEL_CLIENT_JS, CODE_PANEL_CSS, CODE_PANEL_HEADER_HTML, CODE_PANEL_HTML } from './code-panel.js';
import { PASSWORD_NOTICE_CLIENT_JS, PASSWORD_NOTICE_CSS, PASSWORD_NOTICE_HTML } from './password-notice.js';
import { HIVE_BAR_CLIENT_JS, HIVE_BAR_CSS, HIVE_BAR_HTML } from './hive-tools-bar.js';
import { CODE_BLOCKS_CLIENT_JS } from './code-page.js';
import { HARNESS_BAR_HTML, HARNESS_CLIENT_JS, HARNESS_CSS, HARNESS_DIALS_HTML, HARNESS_HEADER_HTML } from './harness-ui.js';
import { netSkillIcon } from './net-skill-icon.js';
import { ORB_CLIENT_JS, ORB_CSS } from './voice-orb.js';
import { SPEAK_CLIENT_JS } from './voices.js';
import { PACE_CLIENT_JS } from '../models && skills/core/open-model/pace.js';
import { PEOPLE_CLIENT_JS, PEOPLE_CSS, PEOPLE_HEADER_HTML, PEOPLE_HTML } from './people-chat.js';
import { PROMPT_BUTTON_CLIENT_JS, PROMPT_BUTTON_CSS } from './prompt-buttons.js';
import { SOURCE_CLIENT_JS, SOURCE_CSS } from './sources.js';
import { UPLOAD_CLIENT_JS, UPLOAD_CSS } from './uploads.js';
import { AVATAR_BODY_CSS } from './avatar-body.js';
import { CONTEXT_CLIENT_JS, CONTEXT_CSS } from './chat-context.js';
import { STUDIO_PANEL_CLIENT_JS, STUDIO_PANEL_CSS, STUDIO_PANEL_HEADER_HTML, STUDIO_PANEL_HTML } from './studio-panel.js';
import { COLLAB_CLIENT_JS, COLLAB_CSS, COLLAB_HEADER_HTML, COLLAB_HTML } from './collab-panel.js';
import { PLUS_CLIENT_JS, PLUS_CSS, plusHtml } from './chat-plus.js';
import { VISUAL_CLIENT_JS, VISUAL_CSS } from './visuals.js';

export const HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>Neuroclaw Terminal</title>
<style>
  :root {
    --primary: #b9b9b9;
    --primary-light: #d8d8d8;
    --secondary: #f0f0f0;
    --bg-dark: #0e0e0e;
    --bg-light: #151515;
    --border: rgba(235, 235, 235, 0.2);
    --text: #f0f0f0;
    --blur-radius: 40px;
    --saturation: 1.8;
    --contrast: 1.15;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    background: var(--bg-dark);
    color: var(--text);
    font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif;
    height: 100vh;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    overflow-x: hidden;
  }

  #header {
    backdrop-filter: blur(var(--blur-radius)) saturate(var(--saturation)) contrast(var(--contrast));
    background: rgba(20, 23, 28, 0.7);
    padding: 16px 24px;
    border-bottom: 1px solid var(--border);
    border-radius: 0 0 34px 34px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    position: relative;
    box-shadow: 0 2px 8px rgba(255, 255, 255, 0.08) inset,
                0 -1px 3px rgba(0, 0, 0, 0.2) inset;
  }

  #header h1 {
    font-size: 16px;
    font-weight: 500;
    letter-spacing: 0.5px;
  }

  #status-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    display: inline-block;
    margin-right: 10px;
    animation: specularGlow 2s infinite;
  }

  #status-dot.online {
    background: #4dff4d;
    box-shadow: 0 0 12px #4dff4d, 0 0 24px rgba(77, 255, 77, 0.4);
  }

  #status-dot.offline {
    background: #ff4d7a;
    box-shadow: 0 0 12px #ff4d7a, 0 0 24px rgba(255, 77, 122, 0.4);
  }

  #chat-container {
    flex: 1;
    overflow-y: auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    scroll-behavior: smooth;
  }

  .message {
    position: relative;
    max-width: 85%;
    padding: 12px 18px;
    border-radius: 24px;
    line-height: 1.6;
    font-size: 14px;
    animation: morphicExpand 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    backdrop-filter: blur(20px);
    border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgba(255, 255, 255, 0.04) inset,
                0 8px 16px rgba(0, 0, 0, 0.12);
  }

  .message::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 24px;
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.1) 0%, transparent 50%);
    pointer-events: none;
  }

  .copy-btn, .edit-btn, .dots-btn {
    background: none;
    border: none;
    color: var(--primary);
    opacity: 0.5;
    cursor: pointer;
    transition: all 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
    font-size: 13px;
    padding: 4px 6px;
  }

  .copy-btn:hover, .edit-btn:hover, .dots-btn:hover,
  .copy-btn:focus, .edit-btn:focus, .dots-btn:focus {
    opacity: 1;
    transform: scale(1.1);
  }

  .edit-area {
    width: 100%;
    box-sizing: border-box;
    background: rgba(14, 16, 20, 0.6);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 12px;
    font: inherit;
    padding: 8px 12px;
    resize: vertical;
    min-height: 5em;
    backdrop-filter: blur(20px);
  }

  .edit-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }

  .edit-actions button {
    background: var(--primary);
    color: white;
    border: none;
    border-radius: 8px;
    font-size: 12px;
    padding: 6px 14px;
    cursor: pointer;
    transition: all 0.2s;
    font-weight: 500;
  }

  .edit-actions button:hover {
    background: var(--primary-light);
    transform: translateY(-2px);
    box-shadow: 0 4px 12px rgba(185,185,185, 0.3);
  }

  .edited-tag {
    color: var(--primary);
    opacity: 0.6;
    font-size: 11px;
    margin-left: 8px;
  }

  .details {
    margin-top: 10px;
    border-left: 3px solid var(--primary);
    padding: 8px 12px;
    background: rgba(185,185,185, 0.05);
    border-radius: 0 8px 8px 0;
    font-size: 12px;
    color: var(--text);
    backdrop-filter: blur(10px);
  }

  .details h4 {
    margin: 0 0 6px;
    font-size: 12px;
    color: var(--primary);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 600;
  }

  .details dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    margin: 0 0 8px;
  }

  .details dt {
    opacity: 0.65;
    font-weight: 500;
  }

  .details dd {
    margin: 0;
    word-break: break-word;
    color: var(--text);
  }

  .details ul {
    margin: 0 0 8px;
    padding-left: 20px;
  }

  .details .none {
    opacity: 0.5;
    font-style: italic;
  }

  .message.user {
    align-self: flex-end;
    background: rgba(185,185,185, 0.1);
    border-color: rgba(185,185,185, 0.3);
  }

  .message.ai {
    align-self: flex-start;
    background: rgba(232, 234, 237, 0.05);
  }

  .message.system {
    align-self: center;
    background: rgba(185,185,185, 0.05);
    border-color: rgba(185,185,185, 0.2);
    color: var(--text);
    opacity: 0.8;
    font-style: italic;
    font-size: 12px;
  }

  .message.error {
    align-self: center;
    background: rgba(255, 77, 122, 0.1);
    border-color: rgba(255, 77, 122, 0.3);
    color: #ff8b9e;
  }

  .timestamp {
    font-size: 11px;
    color: var(--text);
    opacity: 0.6;
    margin-top: 6px;
  }

  #input-area {
    border-top: 1px solid var(--border);
    padding: 16px 24px calc(16px + env(safe-area-inset-bottom, 0px));
    background: rgba(20, 23, 28, 0.4);
    backdrop-filter: blur(30px);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    position: relative;
  }

  #input {
    flex: 1 1 220px;
    min-width: 220px;
    background: rgba(11, 13, 16, 0.5);
    border: 1px solid var(--border);
    color: var(--text);
    padding: 12px 20px;
    font-family: inherit;
    font-size: 14px;
    outline: none;
    border-radius: 999px;
    transition: all 0.2s;
    backdrop-filter: blur(10px);
  }

  textarea#input {
    resize: none;
    line-height: 20px;
    height: 46px;
    max-height: 160px;
    overflow-y: hidden;
    display: block;
  }
  textarea#input.multi { border-radius: 22px; overflow-y: auto; }

  #input:focus {
    border-color: var(--primary);
    background: rgba(11, 13, 16, 0.7);
    box-shadow: 0 0 0 3px rgba(185,185,185, 0.1),
                0 2px 8px rgba(185,185,185, 0.15);
  }

  #input:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  #send-btn, #clear-btn, #search-btn {
    border: none;
    cursor: pointer;
    font-family: inherit;
    font-size: 14px;
    border-radius: 999px;
    backdrop-filter: blur(12px);
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    font-weight: 500;
    letter-spacing: 0.3px;
  }

  #send-btn {
    background: rgba(185,185,185, 0.16);
    color: var(--primary-light);
    border: 1px solid rgba(185,185,185, 0.5);
    padding: 12px 26px;
    box-shadow: 0 1px 0 rgba(229, 229, 229, 0.3) inset, 0 8px 22px rgba(168,168,168, 0.18);
  }

  #send-btn:hover {
    background: rgba(185,185,185, 0.28);
    border-color: rgba(185,185,185, 0.8);
    transform: translateY(-2px) scale(1.03);
    box-shadow: 0 1px 0 rgba(229, 229, 229, 0.4) inset, 0 10px 28px rgba(168,168,168, 0.3);
  }

  #send-btn:active {
    transform: translateY(0) scale(0.95);
  }

  #neurons-wrap, #questions-wrap, #persistence-wrap, #limit-wrap { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; font-size: 12px; }
  #time-limit, .nc-limit-edit { width: 6.5em; font: inherit; font-size: 12px; padding: 2px 6px; border-radius: 6px; border: 1px solid rgba(127,127,127,0.45); background: transparent; color: inherit; }
  #time-limit.bad { border-color: #c0392b; }
  @media (max-width: 600px) { #time-limit { min-height: 44px; font-size: 16px; } }
  #neurons, #questions, #persistence { width: 96px; accent-color: #b6b6b6; }
  #neurons-out, #questions-out, #persistence-out { min-width: 2.2em; opacity: 0.8; }
  /* Auto routing: Auto picks effort, where to answer and how much of the network runs; Instant answers fast; Optimize tidies the prompt. */
  #route-wrap { display: flex; align-items: center; gap: 12px; flex: 0 0 auto; font-size: 12px; }
  .split-agents summary { cursor: pointer; padding: 3px 0; overflow-wrap: anywhere; }
  .split-agents .split-out { white-space: pre-wrap; overflow-wrap: anywhere; margin: 4px 0 8px; padding: 10px 14px; border-radius: 18px; background: rgba(244,244,244,.07); }
  .panel-btn { opacity: 1; color: var(--text); }
  .zip-view, .commands-view { cursor: default; }
  .command-code { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; font-size: 11.5px; }
  .zip-view .zip-save { margin-top: 8px; padding: 6px 14px; font: inherit; color: #d8d8d8; background: rgba(185,185,185,.16); border: 1px solid rgba(185,185,185,.5); border-radius: 999px; cursor: pointer; }
  .zip-view .zip-save:hover { background: rgba(185,185,185,.28); }
  @media (max-width: 600px) { .zip-view .zip-save { min-height: 44px; } }
${TEAM_MODE_CSS}
  .route-opt { display: flex; align-items: center; gap: 5px; cursor: pointer; white-space: nowrap; }
  .route-opt input { accent-color: #b6b6b6; margin: 0; }
  .route-opt input:disabled + span { opacity: 0.4; }
  #send-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }

  #settings-link {
    background: rgba(242, 242, 242, 0.07);
    color: var(--text);
    padding: 8px 16px;
    border: 1px solid var(--border);
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 500;
    letter-spacing: 0.3px;
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  #settings-link:hover {
    background: rgba(185,185,185, 0.2);
    border-color: var(--primary);
    color: var(--primary);
    transform: translateY(-1px);
  }

  #send-btn, #clear-btn, #search-btn, #settings-link, #ncc-toggle { min-height: 44px; }

  .message { overflow-wrap: anywhere; }

  /* An iPhone's rounded corners, camera and home bar (0 everywhere else): the page reaches the edges, its contents do not. */
  body { padding-left: env(safe-area-inset-left, 0px); padding-right: env(safe-area-inset-right, 0px); }

  /* Phones and narrow windows: nothing wider than the screen, the input stays above the keyboard and the home bar. */
  @media (max-width: 520px) {
    #header { padding: 12px 16px; flex-wrap: wrap; gap: 8px; }
    #header > div { flex-wrap: wrap; gap: 8px !important; }
    #chat-container { padding: 16px; }
    #input-area { padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)); gap: 8px; }
    #send-btn { padding: 12px 20px; }
    .message { max-width: 94%; }
  }

  #clear-btn, #search-btn {
    background: rgba(242, 242, 242, 0.07);
    color: var(--text);
    padding: 8px 16px;
    border: 1px solid var(--border);
    opacity: 0.7;
  }

  #clear-btn:hover, #search-btn:hover, #search-btn[aria-expanded="true"] {
    background: rgba(185,185,185, 0.2);
    border-color: var(--primary);
    color: var(--primary);
    opacity: 1;
    transform: translateY(-1px);
  }

  *:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  .thinking {
    color: var(--primary);
    font-style: italic;
    font-size: 12px;
    align-self: flex-start;
    animation: breathing 2s ease-in-out infinite;
    opacity: 0.7;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border-width: 0;
  }

  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @keyframes morphicExpand {
    from { opacity: 0; transform: scale(0.92) translateY(8px); }
    to { opacity: 1; transform: scale(1) translateY(0); }
  }

  @keyframes breathing {
    0%, 100% { opacity: 0.4; }
    50% { opacity: 1; }
  }

  @keyframes specularGlow {
    0%, 100% { box-shadow: 0 0 12px currentColor, 0 0 24px rgba(var(--primary), 0.4); }
    50% { box-shadow: 0 0 16px currentColor, 0 0 32px rgba(var(--primary), 0.6); }
  }

  ::-webkit-scrollbar {
    width: 8px;
  }

  ::-webkit-scrollbar-track {
    background: transparent;
  }

  ::-webkit-scrollbar-thumb {
    background: rgba(185,185,185, 0.3);
    border-radius: 4px;
  }

  ::-webkit-scrollbar-thumb:hover {
    background: rgba(185,185,185, 0.5);
  }

  #header, #chat-container, #input-area {
    position: relative;
    z-index: 1;
  }
${VISUAL_CSS}
${ORB_CSS}
${PROMPT_BUTTON_CSS}
${SOURCE_CSS}
${UPLOAD_CSS}
${CONTEXT_CSS}
${PLUS_CSS}
${CHAT_KIT_CSS}
${CHAT_LIST_CSS}
${HARNESS_CSS}
${HIVE_BAR_CSS}
${PASSWORD_NOTICE_CSS}
${CODE_PANEL_CSS}
${COLLAB_CSS}
${STUDIO_PANEL_CSS}
${AVATAR_CSS}${AVATAR_HEAD_CSS}
  /* The AI's face (interface/avatar-head.ts): changing mood in the header, where a click opens its window, and still
     beside each reply. */
${AVATAR_BODY_CSS}  /* No face by default: a small ring in the header opens the avatar's window. With a body picked there, it stands in the
     corner of a wide window, where the AI can move it while you talk. */
  #header h1 { display: flex; align-items: center; gap: 10px; }
  #header h1 #status-dot { flex: none; margin: 0; }
  @media (max-width: 1240px) { #header > div { gap: 9px !important; } }
  #nc-face { display: block; flex: none; width: 36px; height: 36px; box-sizing: border-box; border-radius: 50%; border: 3px solid var(--nc-line, rgba(235,235,235,.35)); box-shadow: inset 0 0 8px rgba(240,240,240,.18); transition: transform .3s cubic-bezier(.34,1.56,.64,1); }
  #nc-face:hover { transform: scale(1.08); }
  #nc-figure { position: fixed; z-index: 1; right: 8px; bottom: 150px; width: 210px; height: 400px; pointer-events: none; }
  @media (max-width: 1240px), (max-height: 700px) { #nc-figure { display: none; } }
  @media (prefers-reduced-motion: reduce) { #nc-face { transition: none; } }
${PEOPLE_CSS}
${SHARE_CSS}
  /* A short window or screen (a phone on its side, an old small phone): the bars become one line each, swiped sideways,
     so most of the height is left for the chat. */
  @media (max-height: 600px) {
    #header { padding: 6px 16px; border-radius: 0 0 26px 26px; }
    #header > div, #nc-ideas, #nc-hive:has(> #nc-hive-list:empty) { flex-wrap: nowrap !important; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; }
    #header > div { min-width: 0; padding: 2px 0; gap: 8px !important; }
    #header > div > *, #nc-ideas > *, #nc-hive:has(> #nc-hive-list:empty) > :not(#nc-hive-list) { flex: 0 0 auto; }
    #nc-ideas, #nc-hive { padding: 4px 16px 0; }
    #nc-ideas-list:not(:empty) { display: flex; gap: 8px; }
    #chat-container { padding-top: 12px; padding-bottom: 12px; }
    #input-area { padding-top: 8px; padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px)); }
  }
  @media (max-height: 600px) and (min-width: 521px) { #header { flex-wrap: nowrap !important; gap: 16px; } #header h1 { white-space: nowrap; } }
</style>
</head>
<body>
${CHAT_LIST_HTML}
${CODE_PANEL_HTML}
${COLLAB_HTML}
${STUDIO_PANEL_HTML}
<div id="header">
  <h1><a id="nc-face" href="/avatar" title="Talk to your AI face to face" aria-label="Open your AI's avatar"></a><span id="status-dot" class="offline" role="img" aria-label="System status: Offline"></span>Neuroclaw v__APP_VERSION__</h1>
  <div style="display:flex; align-items:center; gap:15px;">
    ${CHAT_LIST_HEADER_HTML}
    ${PEOPLE_HEADER_HTML}
    ${STUDIO_PANEL_HEADER_HTML}
    ${COLLAB_HEADER_HTML}
    ${CODE_PANEL_HEADER_HTML}
    <a class="nc-pill" href="/agent" title="The agent: give it work, watch it, see what it learned">Agent</a>
    <a id="settings-link" href="/settings" aria-label="Open settings">Settings</a>
    <button id="search-btn" aria-label="Search the chat" aria-controls="nc-search" aria-expanded="false">Search</button>
    <button id="clear-btn" aria-label="Clear chat history">Clear</button>
    ${HARNESS_HEADER_HTML}
    <div id="status-text" style="font-size:12px; color:var(--text); opacity:0.6;">Starting...</div>
  </div>
</div>
<div id="nc-search" role="search" hidden>
  <label for="nc-search-input" class="sr-only">Search messages</label>
  <input id="nc-search-input" type="search" placeholder="Search messages" autocomplete="off">
  <output id="nc-search-count" for="nc-search-input"></output>
  <button type="button" id="nc-search-close" aria-label="Close search">Close</button>
</div>
${CHAT_LIST_BANNER_HTML}
<div id="chat-container" role="log" aria-live="polite" aria-atomic="false"></div>
${HARNESS_BAR_HTML}
${HIVE_BAR_HTML}
${PEOPLE_HTML}
<div id="nc-replying" hidden></div>
${TEAM_MODE_NOTE_HTML}
${PASSWORD_NOTICE_HTML}
<div id="input-area">
  ${plusHtml(`
  <label id="neurons-wrap" for="neurons" title="Neurons: how confident it acts. Low asks more questions. High assumes. Very high does it both ways. Under 50 it first searches the wiki, your notes and earlier replies, and answers at once when it finds it. Otherwise it does not change how fast it answers: that is the time box beside it.">
    <span class="nc-dim">Neurons</span>
    <input type="range" id="neurons" min="0" max="100" step="5" value="50" aria-label="Neurons, how confident the AI acts, 0 to 100" aria-valuetext="50, balanced">
    <output id="neurons-out" for="neurons">50</output>
  </label>
  <label id="questions-wrap" for="questions" title="Questions: how often it asks when it is not sure. Low assumes and gets on with it. High asks first.">
    <span class="nc-dim">Questions</span>
    <input type="range" id="questions" min="0" max="100" step="5" value="50" aria-label="Questions, how often the AI asks when it is not sure, 0 to 100" aria-valuetext="50, sometimes">
    <output id="questions-out" for="questions">50</output>
  </label>
  <label id="persistence-wrap" for="persistence" title="Persistence: how long it keeps at a task before it answers or gives up. Low stops at the first answer that works. High keeps checking, fixing and trying another way.">
    <span class="nc-dim">Persistence</span>
    <input type="range" id="persistence" min="0" max="100" step="5" value="50" aria-label="Persistence, how long the AI keeps at a task, 0 to 100" aria-valuetext="50, steady">
    <output id="persistence-out" for="persistence">50</output>
  </label>
  <label id="limit-wrap" for="time-limit" title="Answer within: the time shown is how long it is guessed to take. Type your own (30s, 2m, 1h) and it must answer in that time: it runs as much of itself as fits, and everything it runs for the answer (tools, commands, research) stops at the limit. Empty = no limit. You can also change it while it answers by clicking its timer.">
    <span class="nc-dim">Answer in</span>
    <input type="text" id="time-limit" size="6" autocomplete="off" spellcheck="false" placeholder="no limit" aria-label="Time limit for the answer, for example 30s or 2m. Empty for no limit.">
  </label>
  ${HARNESS_DIALS_HTML}
  `, `
  <span id="route-wrap" role="group" aria-label="How the AI picks effort and processor">
    <label class="route-opt" for="route-auto" title="Auto: for each message it picks how hard to try, whether to answer on this device or a bigger computer, and how much of its network to run."><input type="checkbox" id="route-auto" checked><span>Auto</span></label>
    <label class="route-opt" for="route-instant" title="Instant: answer fast. Lowest effort, the lightest engine, and only the most relevant part of the network."><input type="checkbox" id="route-instant"><span>Instant</span></label>
    <label class="route-opt" for="route-optimize" title="Optimize prompt: tidy the message before it is sent (filler and repeats out, nothing added). Not used with Instant."><input type="checkbox" id="route-optimize"><span>Optimize prompt</span></label>
    <label class="route-opt" for="route-split" title="Split: when a message asks for several things, the AI may give each to its own agent and put the answers together. Slower. Asking for it in words (send two agents to ...) works without this switch. Not used with Instant."><input type="checkbox" id="route-split"><span>Split</span></label>
    ${TEAM_MODE_HTML}
    <label class="route-opt" for="route-hive" title="Hive: when you ask a question, 3 AIs each answer it alone and you get the answer most of them reached. Right more often, but about 5 times slower. Writing, jobs and small talk stay with one AI. Saying it in words (ask the hive mind ...) works for any message. Needs Kimi. Not used with Instant."><input type="checkbox" id="route-hive"><span>Hive</span></label>
  </span>
  `)}
  <label for="input" class="sr-only">Message</label>
  <textarea id="input" rows="1" placeholder="Type a message..." enterkeyhint="send" autofocus></textarea>
  <button id="send-btn">Send</button>
</div>
<script>${PASSWORD_NOTICE_CLIENT_JS}</script>
<script>${VISUAL_CLIENT_JS}</script>
<script>${ORB_CLIENT_JS}</script>
<script>${SPEAK_CLIENT_JS}</script>
<script>${PROMPT_BUTTON_CLIENT_JS}</script>
<script>${SOURCE_CLIENT_JS}</script>
<script>${UPLOAD_CLIENT_JS}</script>
<script>${LIVE_SCREEN_CLIENT_JS}${SHARE_CLIENT_JS}${LIVE_STREAM_CLIENT_JS}${LIVE_SCREEN_BUTTON_JS}</script>
<script>${CONTEXT_CLIENT_JS}</script>
<script>${PLUS_CLIENT_JS}</script>
<script>${CHAT_KIT_CLIENT_JS}</script>
<script>${PEOPLE_CLIENT_JS}</script>
<script>${CHAT_LIST_CLIENT_JS}</script>
<script>${CODE_PANEL_CLIENT_JS}</script>
<script>${COLLAB_CLIENT_JS}</script>
<script>${STUDIO_PANEL_CLIENT_JS}</script>
<script>${AVATAR_CLIENT_JS}${AVATAR_HEAD_CLIENT_JS}</script>
<script>${CODE_BLOCKS_CLIENT_JS}</script>
<script>
  const chat = document.getElementById('chat-container');
  // The AI's body, if one was picked in the avatar's window (localStorage nc_avatar) and there is room for it; otherwise nothing.
  let aiFace = { ncMood() {} };
  (() => {
    let kind = null; try { kind = localStorage.getItem('nc_avatar'); } catch (e) {}
    if ((kind !== 'male' && kind !== 'female') || !matchMedia('(min-width: 1241px) and (min-height: 701px)').matches) return;
    const s = document.createElement('script'); s.src = '/avatar-body.js';
    s.onload = () => {
      const el = ncBody(kind, { ready: () => { ncBody.follow(el, kind); aiFace = el; }, fail: () => el.parentNode.remove() });
      if (!el) return;
      const box = document.createElement('div'); box.id = 'nc-figure'; box.appendChild(el); document.body.appendChild(box);
    };
    document.head.appendChild(s);
  })();
  const input = document.getElementById('input');
  const sendBtn = document.getElementById('send-btn');
  // Neurons: how confident the AI acts (0-100), its own input beside the message. Kept in this browser only.
  // It does not change speed (Zach, Dec 23): time is the "Answer in" box (core/open-model/pace.ts).
${PACE_CLIENT_JS}
  const neuronsEl = document.getElementById('neurons');
  const neuronsOut = document.getElementById('neurons-out');
  const NEURONS_WORDS = [[90, 'certain'], [75, 'assured'], [50, 'balanced'], [25, 'cautious'], [0, 'unsure']];
  function showNeurons() {
    const v = Number(neuronsEl.value);
    const w = NEURONS_WORDS.find(function (x) { return v >= x[0]; })[1];
    neuronsOut.textContent = String(v);
    neuronsEl.setAttribute('aria-valuetext', v + ', ' + w);
    neuronsEl.title = 'Neurons ' + v + ': ' + w + '.' + (v < 50 ? ' Looks in the wiki, your notes and earlier replies first.' : '');
  }
  try { const saved = localStorage.getItem('nc-neurons'); if (saved !== null && saved !== '') neuronsEl.value = saved; } catch (e) { /* storage may be blocked */ }
  showNeurons();
  neuronsEl.addEventListener('input', function () { showNeurons(); try { localStorage.setItem('nc-neurons', neuronsEl.value); } catch (e) { /* not saved */ } });
  // Answer in: the time limit (core/open-model/pace.ts). Empty, it shows the guessed time (the run clock's guess
  // for a chat turn, GET /api/run-clock?kind=chat&next=1); typed, the AI must answer in that time. Kept in this browser.
  const limitEl = document.getElementById('time-limit');
  function limitMs() {
    const t = limitEl.value.trim();
    if (!t) return null;
    const ms = ncReadTime(t);
    return ms !== null && ms >= 1000 ? ms : null;
  }
  function showLimit() {
    const t = limitEl.value.trim(), ms = limitMs();
    limitEl.classList.toggle('bad', !!t && ms === null);
    limitEl.title = !t ? 'No limit. ' + (limitEl.placeholder.charAt(0) === '~' ? 'Guessed time: ' + limitEl.placeholder.slice(1) + '. ' : '') + 'Type a time (30s, 2m, 1h) and it must answer in it.'
      : ms === null ? 'Not a time it can read. Try 30s, 2m, 1h 30m or 1:30 (1 second at least).'
      : 'It must answer within ' + ncSpanWords(ms) + ': it runs as much of itself as fits, and stops at the limit.';
  }
  function guessLimit() {
    fetch('/api/run-clock?kind=chat&next=1').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && d.next && d.next.basis === 'history' && d.next.remainingMs > 0) limitEl.placeholder = '~' + ncSpan(d.next.remainingMs, 'minutes');
      showLimit();
    }).catch(function () {});
  }
  try { const savedLimit = localStorage.getItem('nc-time-limit'); if (savedLimit) limitEl.value = savedLimit; } catch (e) { /* storage may be blocked */ }
  showLimit(); guessLimit();
  limitEl.addEventListener('input', function () { showLimit(); try { localStorage.setItem('nc-time-limit', limitEl.value.trim()); } catch (e) { /* not saved */ } });
  limitEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.focus(); } });
  // Questions: how often the AI asks when it is not sure (0-100), its own input beside the message. Kept in this browser only.
  const questionsEl = document.getElementById('questions');
  const questionsOut = document.getElementById('questions-out');
  const QUESTIONS_WORDS = [[90, 'always'], [70, 'often'], [40, 'sometimes'], [15, 'rarely'], [0, 'never']];
  function showQuestions() {
    const v = Number(questionsEl.value);
    const w = QUESTIONS_WORDS.find(function (x) { return v >= x[0]; })[1];
    questionsOut.textContent = String(v);
    questionsEl.setAttribute('aria-valuetext', v + ', ' + w);
  }
  try { const savedQ = localStorage.getItem('nc-questions'); if (savedQ !== null && savedQ !== '') questionsEl.value = savedQ; } catch (e) { /* storage may be blocked */ }
  showQuestions();
  questionsEl.addEventListener('input', function () { showQuestions(); try { localStorage.setItem('nc-questions', questionsEl.value); } catch (e) { /* not saved */ } });
  // Persistence: how long the AI keeps at a task (0-100), sent as the effort dial (core/effort.ts: how many times it
  // checks its answer, and in the tool harness how many steps it may take). Kept in this browser only.
  const persistenceEl = document.getElementById('persistence');
  const persistenceOut = document.getElementById('persistence-out');
  const PERSISTENCE_WORDS = [[90, 'relentless'], [70, 'thorough'], [40, 'steady'], [15, 'light'], [0, 'first answer']];
  function showPersistence() {
    const v = Number(persistenceEl.value);
    const w = PERSISTENCE_WORDS.find(function (x) { return v >= x[0]; })[1];
    persistenceOut.textContent = String(v);
    persistenceEl.setAttribute('aria-valuetext', v + ', ' + w);
  }
  try { const savedP = localStorage.getItem('nc-persistence'); if (savedP !== null && savedP !== '') persistenceEl.value = savedP; } catch (e) { /* storage may be blocked */ }
  showPersistence();
  persistenceEl.addEventListener('input', function () { showPersistence(); try { localStorage.setItem('nc-persistence', persistenceEl.value); } catch (e) { /* not saved */ } });
  // Auto routing switches. Auto is on unless it was turned off; Instant and Optimize start off. Kept in this browser only.
  const routeAutoEl = document.getElementById('route-auto');
  const routeInstantEl = document.getElementById('route-instant');
  const routeOptimizeEl = document.getElementById('route-optimize');
  const routeSplitEl = document.getElementById('route-split');
  const routeHiveEl = document.getElementById('route-hive');
  function loadRoute(el, key, fallback) {
    let v = fallback;
    try { const saved = localStorage.getItem(key); if (saved === '1' || saved === '0') v = saved === '1'; } catch (e) { /* storage may be blocked */ }
    el.checked = v;
    el.addEventListener('change', function () { showRoute(); try { localStorage.setItem(key, el.checked ? '1' : '0'); } catch (e) { /* not saved */ } });
  }
  // Instant answers at once, so it needs Auto's picking and has no use for a tidy-up first.
  function showRoute() {
    if (routeInstantEl.checked) routeAutoEl.checked = true;
    routeAutoEl.disabled = routeInstantEl.checked;
    routeOptimizeEl.disabled = routeInstantEl.checked;
    routeSplitEl.disabled = routeInstantEl.checked;
    routeHiveEl.disabled = routeInstantEl.checked;
    if (window.ncTeamMode) ncTeamMode.draw();
    // With Auto on the AI picks how often to ask, so the slider is not used.
    questionsEl.disabled = routeAutoEl.checked;
    document.getElementById('questions-wrap').style.opacity = routeAutoEl.checked ? '0.4' : '';
    const qw = document.getElementById('questions-wrap');
    if (!qw.dataset.title) qw.dataset.title = qw.title;
    qw.title = routeAutoEl.checked ? 'Questions: Auto picks this for each message. Turn Auto off to set it by hand.' : qw.dataset.title;
    // Persistence works the same way: Auto picks the effort for each message.
    persistenceEl.disabled = routeAutoEl.checked;
    const pw = document.getElementById('persistence-wrap');
    pw.style.opacity = routeAutoEl.checked ? '0.4' : '';
    if (!pw.dataset.title) pw.dataset.title = pw.title;
    pw.title = routeAutoEl.checked ? 'Persistence: Auto picks this for each message. Turn Auto off to set it by hand.' : pw.dataset.title;
  }
  loadRoute(routeAutoEl, 'nc-route-auto', true);
  loadRoute(routeInstantEl, 'nc-route-instant', false);
  loadRoute(routeOptimizeEl, 'nc-route-optimize', false);
  loadRoute(routeSplitEl, 'nc-route-split', false);
  loadRoute(routeHiveEl, 'nc-route-hive', true);
  showRoute();
${TEAM_MODE_CLIENT_JS}
  const clearBtn = document.getElementById('clear-btn');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  // Settings > Chat > "Remember chats". Off, every new chat starts incognito. The choice is kept on the server
  // (shared by every device) and mirrored here so the first paint after a reload already knows it.
  let keepHistory = true;
  try { keepHistory = localStorage.getItem('nc_keep_hist') !== '0'; } catch (e) { /* storage blocked */ }
  // Settings > Sources: 'focus' opens a source at its passage, 'link' opens the bare page, 'off' asks for none and shows
  // the titles as plain words. Mirrored in localStorage so the first paint after a reload already knows it.
  let sourceMode = 'focus';
  try { sourceMode = localStorage.getItem('nc_sources') || 'focus'; } catch (e) { /* storage blocked */ }
  // Every chat is the one kind of chat, kept by the chat list (interface/chat-list.ts): on the server, or only in
  // this page's memory when it is incognito. The list installs itself further down and loads the chat to show.
  let chatHistory = [];
  const save = () => { if (window.ncChats) ncChats.save(); };
  fetch('/api/app-settings').then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !j.settings) return;
    keepHistory = j.settings.chat.keepLocalHistory !== false;
    if (j.settings.sources) {
      sourceMode = j.settings.sources.show === false ? 'off' : (j.settings.sources.focus === false ? 'link' : 'focus');
      try { localStorage.setItem('nc_sources', sourceMode); } catch (e) { /* storage blocked */ }
    }
    try { localStorage.setItem('nc_keep_hist', keepHistory ? '1' : '0'); } catch (e) { /* storage blocked */ }
  }).catch(() => { /* offline or signed out: keep the local choice */ });
  /** One "label: value" row, skipped entirely when there is no value. */
  function row(dl, label, value) {
    if (value === null || value === undefined || value === '') return;
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = String(value);
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  /** Which agents a reply was split between: each one's part, how it went, and what it wrote (closed until opened). */
  function splitPanel(s) {
    const wrap = document.createElement('div');
    wrap.className = 'split-agents';
    const h = document.createElement('h4');
    h.textContent = s.mode ? s.mode.name + ': the AI wrote ' + s.mode.replies + (s.mode.replies === 1 ? ' reply' : ' replies') + ' for this' : s.hive ? 'Hive mind: ' + s.parts.length + ' minds' : 'Split between ' + s.parts.length + ' agents';
    wrap.appendChild(h);
    if (s.hive) {
      const how = document.createElement('div');
      const n = s.hive.agreed.length;
      how.textContent = n ? n + ' of ' + s.parts.length + ' reached the same answer on their own.' : s.joined === 'ai' ? 'No answer had a majority, so one was written from all of them.' : 'No answer had a majority, so this is the first one.';
      wrap.appendChild(how);
    }
    s.parts.forEach((p) => {
      const item = document.createElement('details');
      const sum = document.createElement('summary');
      const took = p.ms >= 10000 ? Math.round(p.ms / 1000) + ' s' : (p.ms / 1000).toFixed(1) + ' s';
      sum.textContent = p.name + ': ' + p.task + ' (' + (p.status === 'done' ? took + (p.cut ? ', cut short' : '') : p.status === 'failed' ? 'failed' : 'not started') + ')';
      item.appendChild(sum);
      const body = document.createElement('div');
      body.className = 'split-out';
      body.textContent = p.status === 'done' ? p.text : (p.why || '');
      item.appendChild(body);
      if (p.tools && p.tools.length) { const t = document.createElement('div'); t.className = 'none'; t.textContent = 'Tools: ' + p.tools.join(', '); item.appendChild(t); }
      wrap.appendChild(item);
    });
    if (s.hive && s.hive.answers.some((a) => a.answer)) {
      const ul = document.createElement('ul');
      s.hive.answers.forEach((a) => { const li = document.createElement('li'); li.textContent = a.from + ': ' + (a.answer || 'no short answer'); ul.appendChild(li); });
      wrap.appendChild(ul);
    }
    if (s.notes && s.notes.length) {
      const item = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = 'What they told each other (' + s.notes.length + ')';
      item.appendChild(sum);
      const ul = document.createElement('ul');
      s.notes.forEach((n) => { const li = document.createElement('li'); li.textContent = n.from + (n.to === '*' ? '' : ' to ' + n.to) + ': ' + n.text; ul.appendChild(li); });
      item.appendChild(ul);
      wrap.appendChild(item);
    }
    return wrap;
  }

  /** What the person asked just before this reply; with sent, the way it went to the server (a quoted reply in front). */
  function questionBefore(entry, sent) {
    for (let i = (entry ? chatHistory.indexOf(entry) : 0) - 1; i >= 0; i--) if (chatHistory[i].role === 'user') return sent ? wireText(chatHistory[i]) : ncVisuals.plain(chatHistory[i].content);
    return '';
  }

  /**
   * The folders of the turn (core/bun-loop.ts): prompting skills, net skills, plugins in and out, the prompt, the
   * prediction and the response. Asked for when the panel opens, so the guess (made after the reply) is in it; when the
   * server no longer has the turn, the ones kept with the reply are shown.
   */
  const FOLDER_NAMES = [['prompting-skills/', 'Prompting skills'], ['net-skills/', 'Net skills awake', '${netSkillIcon(16)}'], ['neurons/', 'Neurons'], ['effort/', 'Persistence'], ['questions/', 'Questions'], ['memory/', 'Memory'], ['plugins/last/', 'Plugins last time'], ['plugins/in/', 'Plugins in'], ['plugins/out/', 'Plugins out'], ['plugins/error/', 'Plugins failed'], ['prompt/', 'Prompt'], ['prediction/', 'Prediction of your next message'], ['response/', 'Response']];
  function foldersPanel(kept, ask) {
    const wrap = document.createElement('div');
    wrap.className = 'split-agents turn-folders';
    const draw = (files) => {
      wrap.textContent = '';
      if (!files.length) return;
      const h = document.createElement('h4');
      h.textContent = 'Folders of this turn';
      wrap.appendChild(h);
      FOLDER_NAMES.forEach(([dir, title, icon]) => {
        const mine = files.filter((f) => f.path.startsWith(dir));
        if (!mine.length) return;
        const item = document.createElement('details');
        const sum = document.createElement('summary');
        sum.textContent = title + ' (' + mine.length + ')';
        if (icon) { sum.insertAdjacentHTML('afterbegin', icon + ' '); sum.firstChild.style.cssText = 'display:inline-block;vertical-align:-3px'; }
        item.appendChild(sum);
        mine.forEach((f) => {
          const name = document.createElement('div'); name.className = 'none'; name.textContent = f.path;
          const body = document.createElement('div'); body.className = 'split-out'; body.textContent = f.text;
          item.appendChild(name); item.appendChild(body);
        });
        wrap.appendChild(item);
      });
    };
    draw(kept || []);
    if (ask && ask.message && ask.response) {
      fetch('/api/chat/folders', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(ask) })
        .then((r) => r.json()).then((d) => { if (d.files && d.files.length) draw(d.files); }).catch(() => { /* the kept ones stay */ });
    }
    return wrap;
  }

  /** Hands the browser window a file to save. */
  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /** The reply that answered your message, or null while there is none. */
  function answerTo(entry) {
    const at = chatHistory.indexOf(entry);
    for (let i = at + 1; at >= 0 && i < chatHistory.length && chatHistory[i].role !== 'user'; i++) if (chatHistory[i].details) return chatHistory[i];
    return null;
  }

  /** A button in the row under a message that opens a panel in the bubble, and closes it again. */
  function panelButton(ts, div, label, title, cls, make) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dots-btn panel-btn';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.setAttribute('aria-expanded', 'false');
    b.onclick = () => {
      const open = div.querySelector('.' + cls);
      if (open) open.remove();
      else {
        const panel = make();
        panel.classList.add('details', 'split-agents', cls);
        panel.addEventListener('click', (e) => e.stopPropagation());
        div.appendChild(panel);
      }
      b.setAttribute('aria-expanded', String(!open));
    };
    ts.appendChild(b);
  }

  /** The Bun commands the AI ran for one message, as code, with what came back. reply is the answer they were run for. */
  function commandsPanel(reply) {
    const box = document.createElement('div');
    const head = document.createElement('h4');
    head.textContent = 'Bun commands';
    box.appendChild(head);
    const list = document.createElement('div');
    box.appendChild(list);
    const say = (t) => { list.className = 'none'; list.textContent = t; };
    if (!reply) { say('No reply to this message yet, so no commands to show.'); return box; }
    say('Opening…');
    fetch('/api/chat/commands', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ details: { toolCalls: (reply.details && reply.details.toolCalls) || [] } }) })
      .then((r) => { if (!r.ok) throw new Error('no commands'); return r.json(); })
      .then((d) => {
        if (!d.commands.length) { say('The AI ran no Bun commands for this message. The reply was plain text.'); return; }
        list.className = '';
        list.textContent = '';
        d.commands.forEach((c) => {
          const item = document.createElement('details');
          const sum = document.createElement('summary');
          const pic = ncCmdIcon(c.glyph, 15);
          pic.style.cssText = 'display:inline-block;vertical-align:-2px;margin-right:6px';
          sum.appendChild(pic);
          sum.appendChild(document.createTextNode(c.name + (c.ok ? '' : ' (failed)')));
          item.appendChild(sum);
          const code = document.createElement('div');
          code.className = 'split-out command-code';
          code.textContent = c.code.text + (c.code.cut ? ' …' : '');
          item.appendChild(code);
          if (c.output) {
            const what = document.createElement('div'); what.className = 'none'; what.textContent = 'What came back';
            const out = document.createElement('div'); out.className = 'split-out'; out.textContent = c.output;
            item.appendChild(what); item.appendChild(out);
          }
          list.appendChild(item);
        });
      }).catch(() => say('The commands could not be opened. Close this and try again.'));
    return box;
  }

  /**
   * What the zip of one of your own messages is made from (interface/message-bundle.ts): the message, the folders kept
   * with the reply to it, and the guess the reply before it carried.
   */
  function messageZipBody(entry, text) {
    const at = chatHistory.indexOf(entry);
    const reply = answerTo(entry);
    let before = null;
    for (let i = at - 1; i >= 0 && chatHistory[i].role !== 'user'; i--) if (chatHistory[i].details || chatHistory[i].prediction) { before = chatHistory[i]; break; }
    return {
      message: ncVisuals.plain(text), asked: wireText(entry),
      reply: reply ? ncVisuals.plain(reply.content) : undefined, folders: reply ? reply.details.folders : undefined,
      before: before ? { message: questionBefore(before, true), response: ncVisuals.plain(before.content) } : undefined,
      prediction: (before && before.prediction) || undefined,
      at: entry.at, status: entry.status, edited: !!entry.edited
    };
  }

  /** What the zip of a reply is made from (interface/response-bundle.ts). The message you sent after it, if any, scores its guess. */
  function replyZipBody(entry, text) {
    let actualNext = undefined;
    const here = entry ? chatHistory.indexOf(entry) : -1;
    for (let i = here + 1; here >= 0 && i < chatHistory.length; i++) if (chatHistory[i].role === 'user') { actualNext = ncVisuals.plain(chatHistory[i].content); break; }
    return { message: questionBefore(entry), asked: questionBefore(entry, true), response: ncVisuals.plain(text), details: (entry && entry.details) || undefined, prediction: (entry && entry.prediction) || undefined, actualNext };
  }

  /** A zip opened in the bubble: each file closed until clicked, and a button to download it all. */
  function zipPanel(title, url, make, name) {
    const box = document.createElement('div');
    const head = document.createElement('h4');
    head.textContent = title;
    box.appendChild(head);
    const list = document.createElement('div');
    list.className = 'none';
    list.textContent = 'Opening…';
    box.appendChild(list);
    const ask = (view) => fetch(url, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(Object.assign(make(), { view })) })
      .then((r) => { if (!r.ok) throw new Error('no zip'); return r; });
    ask(true).then((r) => r.json()).then((d) => {
      list.className = '';
      list.textContent = '';
      d.files.forEach((f) => {
        const item = document.createElement('details');
        const sum = document.createElement('summary');
        sum.textContent = f.path;
        const body = document.createElement('div');
        body.className = 'split-out';
        body.textContent = f.text;
        item.appendChild(sum);
        item.appendChild(body);
        list.appendChild(item);
      });
      if (d.more && d.more.length) {
        const more = document.createElement('div');
        more.className = 'none zip-more';
        more.textContent = 'Only in the download: ' + d.more.join(', ') + '.';
        list.appendChild(more);
      }
      const get = document.createElement('button');
      get.type = 'button';
      get.className = 'zip-save';
      get.textContent = 'Download zip';
      get.onclick = async () => {
        get.disabled = true;
        // The app's window saves without showing anything, so the button says it did.
        try { saveBlob(await (await ask(false)).blob(), name); get.textContent = 'Downloaded'; }
        catch { get.textContent = 'Download failed'; }
        finally { get.disabled = false; setTimeout(() => { get.textContent = 'Download zip'; }, 2000); }
      };
      box.appendChild(get);
    }).catch(() => { list.textContent = 'The zip could not be opened. Close it and try again.'; });
    return box;
  }

  /**
   * What the answer was built from.
   *
   * Renders only what the turn actually recorded. A section with nothing in
   * it says so rather than being hidden -- "no prompting skills applied" is a
   * real and useful answer, and hiding it would make an empty panel look like
   * a broken one.
   */
  function detailsPanel(d) {
    const box = document.createElement('div');
    box.className = 'details';
    const head = document.createElement('h4');
    head.textContent = 'How this answer was built';
    box.appendChild(head);
    if (!d) {
      const p = document.createElement('div');
      p.className = 'none';
      p.textContent = 'No details recorded for this response.';
      box.appendChild(p);
      return box;
    }

    const dl = document.createElement('dl');
    if (d.madeBy) row(dl, 'written by', d.madeBy.writer === 'open-model' ? (d.madeBy.model || 'the open model') : d.madeBy.writer === 'search' ? 'found by search, not the model' : d.madeBy.writer === 'plugin' ? 'a plugin, not the model' : d.madeBy.writer === 'mesh' ? 'OneBrain (the mesh)' : d.madeBy.writer === 'app' ? 'the app (a fixed sentence)' : d.madeBy.writer === 'database' ? 'you (your popup database, no AI)' : 'the auto router');
    if (d.toolCalls && d.toolCalls.length) row(dl, 'plugins and tools', d.toolCalls.map(c => c.plugin + '.' + c.tool + (c.ok ? '' : ' (failed)')).join(', '));
    if (d.route) row(dl, 'routed to', d.route.capability + ' (confidence ' + d.route.confidence + ')');
    if (d.autoRoute) {
      const r = d.autoRoute;
      row(dl, 'effort', r.effort.level + ' (' + r.effort.mode + ', ' + (r.effort.source === 'auto' ? 'picked for this message' : r.effort.source === 'manual' ? 'set by hand' : 'instant') + ')');
      if (r.questions) row(dl, 'questions', r.questions.level + ' (' + r.questions.mode + ', ' + (r.questions.source === 'auto' ? 'picked for this message' : r.questions.source === 'manual' ? 'set by hand' : 'instant never asks') + ')');
      row(dl, 'answered', (r.where === 'cloud' ? 'on a bigger computer' : 'on this device') + ' (' + r.engine + ')');
      row(dl, 'processor', r.compute.islandsTotal ? Math.round(r.compute.share * 100) + '%: ' + r.compute.islandsRun.length + ' of ' + r.compute.islandsTotal + ' islands run' : 'whole network (no islands found yet)');
      if (r.code) row(dl, 'code job', r.code.task + (r.code.language ? ' in ' + r.code.language : '') + ', ' + r.code.difficulty);
      if (r.prompt.optimized) row(dl, 'prompt tidied', r.prompt.changes.join(', '));
    }
    if (d.emotion) row(dl, 'read as', 'valence ' + d.emotion.valence + ', arousal ' + d.emotion.arousal);
    if (d.mesh) row(dl, 'mesh', d.mesh.neurons + ' neurons x ' + d.mesh.dimensions + ' dimensions');
    if (d.zipBytes) row(dl, 'zip loop', d.zipBytes + ' archive bytes through the bit neurons');
    if (d.ms !== undefined) row(dl, 'took', d.ms + ' ms');
    if (d.pace) {
      // The answer's time limit (core/open-model/pace.ts): what was asked and what it measured.
      const p = d.pace, sec = function (ms) { return ms >= 10000 ? Math.round(ms / 1000) + ' s' : (ms / 1000).toFixed(1) + ' s'; };
      row(dl, 'response time', sec(p.totalMs) + ' in all, first word after ' + sec(p.firstPieceMs) + ', ' + p.wordsPerSecond + ' words/s');
      row(dl, 'asked for', p.limitMs !== null && p.limitMs !== undefined ? 'an answer within ' + sec(p.limitMs) + (p.cutAtLimit ? ' (it stopped at the limit)' : ' (kept)') : ncPaceWords(p.targetMs));
      row(dl, 'AI size', p.canShrink ? p.islandsAvg + ' of ' + p.islandsFull + ' islands a piece' : 'whole (this model has no islands to leave out)');
    }
    if (dl.children.length) box.appendChild(dl);
    if (d.split && d.split.parts) box.appendChild(splitPanel(d.split));

    const skills = document.createElement('div');
    const sh = document.createElement('h4');
    sh.textContent = 'Prompting skills zipped in';
    skills.appendChild(sh);
    if (d.skills && d.skills.length) {
      const ul = document.createElement('ul');
      d.skills.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
      skills.appendChild(ul);
    } else {
      const p = document.createElement('div');
      p.className = 'none';
      p.textContent = 'none applied';
      skills.appendChild(p);
    }
    box.appendChild(skills);

    const recall = document.createElement('div');
    const rh = document.createElement('h4');
    rh.textContent = 'Recalled from memory';
    recall.appendChild(rh);
    if (d.recalled && d.recalled.length) {
      const ul = document.createElement('ul');
      d.recalled.forEach(r => {
        const li = document.createElement('li');
        li.textContent = '[' + r.similarity + '] ' + r.text;
        ul.appendChild(li);
      });
      recall.appendChild(ul);
    } else {
      const p = document.createElement('div');
      p.className = 'none';
      p.textContent = 'nothing recalled';
      recall.appendChild(p);
    }
    box.appendChild(recall);
    return box;
  }

  function editedTag() {
    const tag = document.createElement('span');
    tag.className = 'edited-tag';
    tag.textContent = '(edited)';
    return tag;
  }

  /**
   * Swap the reply for a textarea, and put it back on save or cancel.
   *
   * The edit is applied to the transcript immediately and reported to the
   * server afterwards. That order is deliberate: the user's own transcript
   * must not depend on the network, and a correction that fails to file is
   * still a correction they made.
   */
  function openEditor(div, content, ts, pen, entry, onSaved) {
    if (div.querySelector('.edit-area')) return;
    const before = content.textContent;
    const area = document.createElement('textarea');
    area.className = 'edit-area';
    area.value = before;
    area.setAttribute('aria-label', 'Edit the AI response');
    const actions = document.createElement('div');
    actions.className = 'edit-actions';
    // saveBtn, not save: the outer scope already has a save() that persists
    // the transcript to localStorage, and shadowing it here means the edit
    // renders and is never stored.
    const saveBtn = document.createElement('button');
    saveBtn.textContent = 'Save';
    const cancel = document.createElement('button');
    cancel.textContent = 'Cancel';
    actions.appendChild(saveBtn);
    actions.appendChild(cancel);

    content.style.display = 'none';
    pen.disabled = true;
    div.insertBefore(area, ts);
    div.insertBefore(actions, ts);
    area.focus();

    const close = () => {
      area.remove();
      actions.remove();
      content.style.display = '';
      pen.disabled = false;
    };
    cancel.onclick = close;
    area.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

    saveBtn.onclick = async () => {
      const next = area.value;
      if (next.trim() === '' || next === before) { close(); return; }
      content.textContent = next;
      onSaved(next);
      // The prompt that produced this reply, for the mistake record: the last
      // user turn before it.
      let prompt = '';
      if (entry) {
        const at = chatHistory.indexOf(entry);
        for (let i = at - 1; i >= 0; i--) {
          if (chatHistory[i].role === 'user') { prompt = chatHistory[i].content; break; }
        }
        entry.content = next;
        entry.edited = true;
        save();
      }
      if (!ts.querySelector('.edited-tag')) ts.appendChild(editedTag());
      close();
      // A correction is written to memory and learned from. An incognito chat leaves nothing behind.
      if (ncChats.incognito()) return;
      try {
        await fetch('/api/chat/correct', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ original: before, corrected: next, prompt })
        });
      } catch { /* the transcript is already fixed; filing it can wait */ }
    };
  }

  // What the voice orb is asked to play: the reply as written (visual blocks kept, so a visual can be cast onto the
  // orb), the question that led to it, and the details of its turn.
  function orbBody(entry, text) {
    let question = '';
    if (entry) {
      const at = chatHistory.indexOf(entry);
      for (let i = at - 1; i >= 0; i--) {
        if (chatHistory[i].role === 'user') { question = ncVisuals.plain(chatHistory[i].content); break; }
      }
    }
    return { message: question, response: text, details: entry && entry.details };
  }
  // Ctrl+Alt+Space, with this page focused, opens the orb on the latest reply, and closes it again.
  function toggleOrb() {
    ncSpeak.stop();
    ncOrb.toggleOpen(() => {
      let last = null;
      for (let i = chatHistory.length - 1; i >= 0; i--) { if (chatHistory[i].role === 'assistant') { last = chatHistory[i]; break; } }
      ncOrb.openReply(last ? orbBody(last, last.content) : null);
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || !e.ctrlKey || !e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    toggleOrb();
  });

  // Chat-kit helpers (interface/chat-kit.ts): ids, dates between days, reactions, replies, receipts, the bar.
  const NL = String.fromCharCode(10);
  let lastDayKey = null;
  let replyTo = null;
  let unread = 0;
  const baseTitle = document.title;
  const replyingBar = document.getElementById('nc-replying');
  function newId() { return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function ensureId(entry) { if (entry && !entry.id) entry.id = newId(); return entry; }
  function snippet(text) { const t = ncVisuals.plain(text || '').split('[visual]').join(' ').split(NL).join(' ').trim(); return t.length > 140 ? t.slice(0, 139) + '…' : t; }
  // What the server gets for a turn: a quoted reply goes first, as a quote, so the AI knows what you answered.
  function wireText(e) {
    // A line written for somebody else keeps their name, also once the chat is an ordinary one again.
    const named = e.from && e.from.id !== 'me' && e.from.id !== 'neuroclaw';
    const body = (named ? ncPeople.writer(e).name + ': ' : '') + ncVisuals.plain(e.content);
    return e.replyTo ? '> ' + e.replyTo.who + ': ' + e.replyTo.text + NL + NL + body : body;
  }
  function nearBottom() { return chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90; }
  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'button';
  jumpBtn.id = 'nc-jump';
  jumpBtn.hidden = true;
  jumpBtn.textContent = 'Latest ↓';
  jumpBtn.setAttribute('aria-label', 'Jump to the latest message');
  jumpBtn.onclick = () => { chat.scrollTop = chat.scrollHeight; jumpBtn.hidden = true; };
  document.getElementById('input-area').appendChild(jumpBtn);
  chat.addEventListener('scroll', () => { if (nearBottom()) jumpBtn.hidden = true; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { unread = 0; document.title = baseTitle; } });
  function findDiv(id) { return id ? chat.querySelector('.message[data-id="' + id + '"]') : null; }
  function showReplying() {
    replyingBar.textContent = '';
    replyingBar.hidden = !replyTo;
    if (!replyTo) return;
    const q = document.createElement('div');
    q.className = 'nc-quote';
    const b = document.createElement('b');
    b.textContent = 'Replying to ' + replyTo.who;
    q.appendChild(b);
    q.appendChild(document.createTextNode(replyTo.text));
    const x = document.createElement('button');
    x.type = 'button';
    x.textContent = '×';
    x.setAttribute('aria-label', 'Cancel the reply');
    x.onclick = () => { replyTo = null; showReplying(); input.focus(); };
    replyingBar.appendChild(q);
    replyingBar.appendChild(x);
  }
  function startReply(entry) {
    replyTo = { id: entry.id, who: ncPeople.writer(entry).name, text: snippet(entry.content) };
    showReplying();
    input.focus();
  }
  function renderReactions(box, entry) {
    box.textContent = '';
    (entry.reactions || []).forEach((emoji) => {
      const r = document.createElement('button');
      r.type = 'button';
      r.className = 'nc-reaction';
      r.textContent = emoji;
      r.title = 'You reacted ' + emoji + '. Click to take it back.';
      r.setAttribute('aria-label', 'Remove your ' + emoji + ' reaction');
      r.onclick = () => toggleReaction(box, entry, emoji);
      box.appendChild(r);
    });
    // The AI's own reactions (chat-tools.ts react): shown, not clickable.
    (entry.aiReactions || []).forEach((emoji) => {
      const r = document.createElement('span');
      r.className = 'nc-reaction nc-ai';
      r.textContent = emoji;
      r.title = 'Neuroclaw reacted ' + emoji;
      r.setAttribute('role', 'img');
      r.setAttribute('aria-label', 'Neuroclaw reacted ' + emoji);
      box.appendChild(r);
    });
  }
  function toggleReaction(box, entry, emoji) {
    const list = entry.reactions || [];
    const at = list.indexOf(emoji);
    if (at >= 0) list.splice(at, 1); else list.push(emoji);
    // Self-learning: a thumbs up or down on the newest reply rates it (/api/self-learn; ignored when learning is off).
    if (at < 0 && entry.role === 'assistant' && !entry.from && (emoji === '👍' || emoji === '👎' || emoji === '❤️')) {
      const lastAi = chatHistory.filter((e) => e.role === 'assistant').pop();
      if (lastAi === entry) fetch('/api/self-learn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'feedback', good: emoji !== '👎' }) }).catch(() => {});
    }
    entry.reactions = list;
    if (!list.length) delete entry.reactions;
    save();
    renderReactions(box, entry);
  }
  function setReceipt(entry, status) {
    entry.status = status;
    save();
    const div = findDiv(entry.id);
    const slot = div && div.querySelector('.nc-receipt-slot');
    if (slot) drawReceipt(slot, entry);
  }
  function drawReceipt(slot, entry) {
    slot.textContent = '';
    if (!entry.status) return;
    const r = document.createElement('span');
    r.className = 'nc-receipt' + (entry.status === 'failed' ? ' failed' : entry.status === 'waiting' ? ' waiting' : '');
    r.textContent = entry.status === 'read' ? '✓✓ Read' : entry.status === 'failed' ? 'Not delivered' : entry.status === 'waiting' ? 'Waiting its turn' : '✓ Sent';
    slot.appendChild(r);
    if (entry.status === 'failed') {
      const again = document.createElement('button');
      again.type = 'button';
      again.className = 'nc-retry';
      again.textContent = 'Retry';
      again.onclick = () => {
        const at = chatHistory.indexOf(entry);
        if (at >= 0) chatHistory.splice(at, 1);
        save();
        renderAll();
        sendMessage(entry.content, undefined, entry);
      };
      slot.appendChild(again);
    }
  }
  function deleteEntry(entry) {
    const at = chatHistory.indexOf(entry);
    if (at < 0) return;
    chatHistory.splice(at, 1);
    save();
    renderAll();
    ncChat.toast('Message deleted', 'Undo', () => {
      chatHistory.splice(Math.min(at, chatHistory.length), 0, entry);
      save();
      renderAll();
    });
  }
  // Edit one of your own messages in place. It changes the transcript (and so what the AI sees next turn); it is
  // not sent again.
  function editOwn(div, content, entry, done) {
    if (div.querySelector('.edit-area')) return;
    const area = document.createElement('textarea');
    area.className = 'edit-area';
    area.value = entry.content;
    area.setAttribute('aria-label', 'Edit your message');
    const actions = document.createElement('div');
    actions.className = 'edit-actions';
    const ok = document.createElement('button');
    ok.textContent = 'Save';
    const no = document.createElement('button');
    no.textContent = 'Cancel';
    actions.appendChild(ok);
    actions.appendChild(no);
    content.style.display = 'none';
    content.after(area, actions);
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    const close = () => { area.remove(); actions.remove(); content.style.display = ''; };
    // A message that is waiting its turn is held back while it is being edited (nextInLine).
    no.onclick = () => { close(); nextInLine(); };
    ok.onclick = () => {
      const next = entry.secretsOk ? area.value : ncSecrets.clean(area.value).text;
      if (!next.trim() || next === entry.content) { no.onclick(); return; }
      entry.content = next;
      entry.edited = true;
      save();
      close();
      done(next);
      nextInLine();
    };
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); no.onclick(); }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ok.click(); }
    });
  }
  function toolButton(bar, label, title, onClick, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    if (cls) b.className = cls;
    b.onclick = (e) => { e.stopPropagation(); onClick(b); };
    bar.appendChild(b);
    return b;
  }
  // A message typed for the AI is handled like your own: you can edit it, and it has no "how it was built".
  function typeOf(m) { return m.role === 'user' || ncPeople.made(m) ? 'user' : 'ai'; }
  function renderAll() {
    const thinking = document.getElementById('thinking-indicator');
    chat.textContent = '';
    lastDayKey = null;
    if (chatHistory.length) {
      chatHistory.forEach(m => addMessage(typeOf(m), m.content, m.time, ensureId(m)));
    } else {
      addMessage('system', 'Neuroclaw ready. Type a message.');
    }
    if (thinking) chat.insertBefore(thinking, firstLater());
    chat.scrollTop = chat.scrollHeight;
    jumpBtn.hidden = true;
    nextInLine(); // a deleted message may have been holding the line, and an undo may have put one back
  }

  // before: the message it goes above (null: at the end).
  function addMessage(type, text, time, entry, before = null) {
    const follow = nearBottom() || type === 'user';
    if (entry && entry.at) {
      const key = ncChat.dayKey(entry.at);
      if (key !== lastDayKey) {
        lastDayKey = key;
        const day = document.createElement('div');
        day.className = 'nc-day';
        day.textContent = ncChat.dayLabel(entry.at);
        chat.insertBefore(day, before);
      }
    }
    const div = document.createElement('div');
    div.className = 'message ' + type;
    if (entry) { ensureId(entry); div.dataset.id = entry.id; }
    if (entry && entry.replyTo) {
      const q = document.createElement('button');
      q.type = 'button';
      q.className = 'nc-quote';
      q.title = 'Show the message this replies to';
      const b = document.createElement('b');
      b.textContent = entry.replyTo.who;
      q.appendChild(b);
      q.appendChild(document.createTextNode(entry.replyTo.text));
      q.onclick = () => {
        const to = findDiv(entry.replyTo.id);
        if (!to) { ncChat.toast('That message is no longer in the chat'); return; }
        to.scrollIntoView({ block: 'center', behavior: 'smooth' });
        to.classList.remove('nc-flash');
        void to.offsetWidth;
        to.classList.add('nc-flash');
      };
      div.appendChild(q);
    }
    // current is what this message says NOW -- an edit changes it, and Copy
    // and the next edit both have to pick up the change rather than the text
    // this message was first rendered with.
    if (entry && Array.isArray(entry.live)) {
      const why = document.createElement('div');
      why.className = 'nc-dim nc-live-why';
      why.textContent = 'By itself, after: ' + entry.live.join('; ');
      div.appendChild(why);
    }
    let current = text;
    if (type === 'ai') {
      const btn = document.createElement('button');
      btn.className = 'copy-btn';
      btn.textContent = 'Copy';
      btn.setAttribute('aria-label', 'Copy AI response');
      btn.onclick = () => {
        navigator.clipboard.writeText(current);
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = 'Copy', 2000);
      };
      div.appendChild(btn);
    }
    const content = document.createElement('div');
    // A visual in the message is drawn as a live panel and the prose around it stays text. content holds only
    // the prose, so a message with a panel gets no pen: editing the prose alone would drop the panel's code.
    const drawn = (type === 'ai' || type === 'user') ? ncVisuals.split(text) : [];
    const hasVisual = drawn.some(p => p.kind === 'visual');
    content.textContent = hasVisual ? drawn.filter(p => p.kind === 'text').map(p => p.text).join('\\n') : text;
    if (hasVisual && !content.textContent) content.style.display = 'none';
    // Prompt buttons: [[ask: Label | prompt]] anywhere in the AI's prose becomes a button, and a click sends the
    // prompt as the next turn. Like a panel, a reply with buttons gets no pen: editing the flattened text would
    // drop the prompts the buttons carry.
    const proseWithButtons = type === 'ai' ? content.textContent : '';
    const hasButtons = !!proseWithButtons && ncButtons.has(proseWithButtons);
    // Sources: [[source: Title | address | passage]] becomes a link chip (see interface/sources.ts). The prose between
    // chips can still carry prompt buttons. A reply with chips gets no pen, for the same reason as buttons.
    const hasSources = !!proseWithButtons && ncSources.has(proseWithButtons);
    if (hasSources) {
      ncSources.render(content, proseWithButtons, sourceMode, (el, t) => {
        if (ncButtons.has(t)) ncButtons.render(el, t, (prompt) => sendMessage(prompt)); else el.textContent = t;
      });
    } else if (hasButtons) ncButtons.render(content, proseWithButtons, (prompt) => sendMessage(prompt));
    else if (!hasVisual && type === 'user') { content.className = 'nc-body'; ncChat.linkify(content, text); }
    else if (!hasVisual && type === 'ai' && ncChat.hasLink(text)) ncChat.linkify(content, text);
    // The reply's own line breaks are kept: without them code, lists and the parts of a split run into one line.
    if (type === 'ai') content.style.whiteSpace = 'pre-wrap';
    div.appendChild(content);
    if (hasVisual) ncVisuals.attach(div, text);
    div.ncText = () => current;
    // Reactions under the bubble, and the bar of quick actions above it (hover, keyboard focus, or a tap).
    if (entry && (type === 'user' || type === 'ai')) {
      const reactions = document.createElement('div');
      reactions.className = 'nc-reactions';
      renderReactions(reactions, entry);
      const bar = document.createElement('div');
      bar.className = 'nc-tools';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Message actions');
      ncChat.quick.forEach((emoji) => toolButton(bar, emoji, 'React ' + emoji, () => toggleReaction(reactions, entry, emoji), 'nc-quick'));
      toolButton(bar, '＋', 'React with another emoji', (b) => ncChat.openPicker(b, (emoji) => {
        if (!(entry.reactions || []).includes(emoji)) toggleReaction(reactions, entry, emoji);
      }, true), 'nc-quick');
      const sep = document.createElement('span');
      sep.className = 'nc-sep';
      bar.appendChild(sep);
      toolButton(bar, 'Reply', 'Reply to this message', () => startReply(entry));
      if (type === 'user') {
        toolButton(bar, 'Copy', 'Copy this message', (b) => {
          navigator.clipboard.writeText(current).then(() => { b.textContent = 'Copied!'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }, () => {});
        });
        if (!hasVisual) toolButton(bar, 'Edit', 'Edit your message', () => editOwn(div, content, entry, (next) => {
          current = next;
          ncChat.linkify(content, next);
          if (!ts.querySelector('.edited-tag')) ts.appendChild(editedTag());
        }));
      }
      toolButton(bar, 'Delete', 'Delete this message', () => deleteEntry(entry));
      div.appendChild(bar);
      div.appendChild(reactions);
      // Keyboard: the bar is hidden until the message has focus, and a hidden button cannot take focus, so the
      // message itself is a Tab stop. Focus on it opens the bar (:focus-within); the next Tab goes into the bar.
      div.tabIndex = 0;
      div.setAttribute('aria-label', (ncPeople.on() || ncPeople.made(entry) ? 'Message from ' + ncPeople.writer(entry).name : type === 'user' ? 'Your message' : 'Reply') + '. Tab for actions.');
      // A tap on a phone opens the bar for this message (and closes it on the others).
      div.addEventListener('click', (e) => {
        if (e.target.closest('button, a, textarea, input, .nc-visual')) return;
        const open = !div.classList.contains('nc-tools-open');
        chat.querySelectorAll('.nc-tools-open').forEach((d) => d.classList.remove('nc-tools-open'));
        if (open) div.classList.add('nc-tools-open');
      });
    }
    const ts = document.createElement('div');
    ts.className = 'timestamp';
    if (type === 'ai') {
      // The pen, underneath the reply. Editing what the AI said is the most
      // valuable signal this thing gets and there was no way to give it: the
      // UI could copy a wrong answer but not fix one, so it stayed wrong in
      // the transcript, in memory, and in whatever the next turn was grounded
      // on.
      const pen = document.createElement('button');
      pen.className = 'edit-btn';
      pen.textContent = '\uD83D\uDD8A\uFE0F';
      pen.title = 'Edit what the AI said';
      pen.setAttribute('aria-label', 'Edit what the AI said');
      pen.onclick = () => openEditor(div, content, ts, pen, entry, (next) => { current = next; });
      if (!hasVisual && !hasButtons && !hasSources) ts.appendChild(pen);

      // Three dots, next to the pen: what the answer was built from. Closed
      // by default -- it is reference, not part of reading the reply.
      const dots = document.createElement('button');
      dots.className = 'dots-btn';
      dots.textContent = '\u22EF';
      dots.title = 'How this answer was built';
      dots.setAttribute('aria-label', 'How this answer was built');
      dots.setAttribute('aria-expanded', 'false');
      let panel = null;
      dots.onclick = () => {
        if (panel) {
          panel.remove();
          panel = null;
          dots.setAttribute('aria-expanded', 'false');
          return;
        }
        panel = detailsPanel(entry && entry.details);
        if (entry && entry.details) panel.appendChild(foldersPanel(entry.details.folders, { message: questionBefore(entry, true), response: ncVisuals.plain(current) }));
        div.appendChild(panel);
        dots.setAttribute('aria-expanded', 'true');
      };
      ts.appendChild(dots);

      // Zip, next to the dots: this reply as response/, plugins/ and prompts/ (interface/response-bundle.ts), opened in the bubble with a download inside.
      panelButton(ts, div, 'Zip', 'View this reply as a zip', 'zip-view', () => zipPanel('Zip of this reply', '/api/chat/bundle', () => replyZipBody(entry, current), 'neuroclaw-reply.zip'));
      if (entry) panelButton(ts, div, 'Bun commands', 'View the Bun commands the AI ran for this reply', 'commands-view', () => commandsPanel(entry));

      // The code in the reply, to run or to open on the Code page (interface/code-page.ts).
      if (ncCode.blocks(ncVisuals.plain(text)).length) panelButton(ts, div, 'Run code', 'Run the code in this reply, or open it on the Code page', 'code-blocks', () => ncCode.panel(ncVisuals.plain(current)));

      // Orb, next to Zip: the reply's audio file (or the system voice) on a circle that swells with the volume.
      const orb = document.createElement('button');
      orb.className = 'dots-btn orb-btn';
      orb.textContent = 'Orb';
      orb.title = 'Hear this reply on the voice orb (Ctrl+Alt+Space)';
      orb.setAttribute('aria-label', 'Play this reply on the voice orb');
      orb.onclick = () => { ncSpeak.stop(); ncOrb.openReply(orbBody(entry, current)); };
      ts.appendChild(orb);
    }
    if (type === 'user' && entry && !ncPeople.made(entry)) {
      // Zip, under your own message too: opens what is in it (interface/message-bundle.ts), with a download inside.
      panelButton(ts, div, 'Zip', 'View this message as a zip', 'zip-view', () => zipPanel('Zip of this message', '/api/chat/bundle/message', () => messageZipBody(entry, current), 'neuroclaw-message.zip'));
      panelButton(ts, div, 'Bun commands', 'View the Bun commands the AI ran for this message', 'commands-view', () => commandsPanel(answerTo(entry)));
    }
    const stamp = document.createElement('span');
    stamp.textContent = time || new Date().toLocaleTimeString();
    if (entry && entry.at) stamp.title = ncChat.fullTime(entry.at);
    ts.appendChild(stamp);
    if (entry && entry.edited) ts.appendChild(editedTag());
    if (entry && entry.stopped) { const cut = document.createElement('span'); cut.textContent = 'stopped'; cut.title = entry.stopped === 'next' ? 'It stopped here to read your next message' : 'You ended this with /stop'; ts.appendChild(cut); }
    if (type === 'user' && entry) {
      const slot = document.createElement('span');
      slot.className = 'nc-receipt-slot';
      drawReceipt(slot, entry);
      ts.appendChild(slot);
    }
    if (entry && entry.attachments) {
      const files = document.createElement('div');
      files.className = 'ncp-files';
      files.textContent = 'Attached: ' + entry.attachments.files.join(', ');
      div.appendChild(files);
    }
    if (entry && ncContext.line(entry)) {
      const added = document.createElement('div');
      added.className = 'ncp-files';
      added.textContent = ncContext.line(entry);
      div.appendChild(added);
    }
    div.appendChild(ts);
    if (entry) ncPeople.dress(div, entry);
    chat.insertBefore(div, before);
    if (follow) chat.scrollTop = chat.scrollHeight;
    else if (type === 'ai') jumpBtn.hidden = false;
  }
  let thinkTimer = 0, hiveTimer = 0, thinkCmds = null, thinkLive = null, thinkRoll = null, thinkClock = null;
  function addThinking(who, turn) {
    // The message box stays open, for the next message or /stop.
    input.placeholder = 'Type your next message, or /stop';
    chat.setAttribute('aria-busy', 'true');
    aiFace.ncMood('thinking');
    const div = document.createElement('div');
    div.className = 'thinking nc-typing';
    div.id = 'thinking-indicator';
    // The thinking icon (interface/thinking-icon.ts): a turning Platonic solid, more faces for more thinking power
    // (the Neurons dial; Instant is the tetrahedron). Then the word, and the seconds so far once it takes a while.
    const level = ncThinkLevel(Number(neuronsEl.value), routeInstantEl.checked);
    const baseTitle = 'Neuroclaw is thinking with ' + neuronsEl.value + ' neurons: ' + NC_SOLIDS[level].name + ' (' + NC_SOLIDS[level].faces + ' faces)';
    div.title = baseTitle;
    const icon = ncThinkSolid(level, 30);
    div.appendChild(icon);
    // The hive at work: one small solid circling the big one for each hive agent (a thinking agent at this turn's
    // power, one only working a few steps lower). Asked every 2 s while the bubble is up.
    const hiveLook = () => fetch('/api/hive-agents').then((r) => r.ok ? r.json() : null).then((d) => {
      if (!icon.isConnected || !d || !Array.isArray(d.agents)) return;
      const busy = d.agents.filter((a) => a.thinking || a.working);
      icon.ncHive(busy.map((a) => a.thinking ? level : Math.max(0, level - 4)));
      div.title = baseTitle + (busy.length ? ' · hive: ' + busy.length + ' at work' : '');
    }).catch(() => {});
    hiveLook();
    hiveTimer = setInterval(hiveLook, 2000);
    const word = document.createElement('span');
    word.className = 'nc-think-word';
    word.textContent = who ? who + ' is thinking' : 'Thinking';
    word.setAttribute('aria-hidden', 'true');
    div.appendChild(word);
    const started = Date.now();
    // The run clock (ncRunTimer, chat-kit.ts): the time so far, rolling up from seconds to minutes, hours, days, weeks
    // and months, and a guess of how much longer this turn will take (GET /api/run-clock).
    // A click on it changes the answer's time limit while it writes (POST /api/time-limit).
    const secs = ncRunTimer(started, { kind: 'chat', editable: true });
    secs.classList.add('nc-think-time');
    div.appendChild(secs);
    thinkTimer = 0;
    thinkClock = secs;
    const said = document.createElement('span');
    said.className = 'sr-only';
    said.textContent = 'Neuroclaw is thinking';
    div.appendChild(said);
    // The commands it runs while it thinks (agent tools, plugins), played in under the word as they happen.
    const cmds = ncThinkCommands(started, { level, onChange: () => { if (nearBottom()) chat.scrollTop = chat.scrollHeight; } });
    div.appendChild(cmds);
    thinkCmds = cmds;
    // The rolling thinking view (ncThinkingRoll, chat-kit.ts): command neurons, Bun commands, zip content before
    // compression and Kimi's bytes, rolling in as they happen. Collapsible; it stops with the bubble.
    const roll = ncThinkingRoll({ since: started, level, open: localStorage.getItem('nc_thinking_roll') !== 'closed' });
    roll.addEventListener('toggle', () => { try { localStorage.setItem('nc_thinking_roll', roll.open ? 'open' : 'closed'); } catch (e) { /* not kept */ } });
    div.appendChild(roll);
    thinkRoll = roll;
    // The reply itself, live, while it is written. The finished one, with its formatting, takes its place.
    if (turn) {
      const live = document.createElement('div');
      live.className = 'nc-live';
      live.hidden = true;
      div.appendChild(live);
      thinkLive = ncLiveReply(turn, live, () => { div.classList.add('nc-writing'); word.textContent = who ? who + ' is writing' : 'Writing'; if (nearBottom()) chat.scrollTop = chat.scrollHeight; });
    }
    // The side panel with each command's code (interface/code-panel.ts): the thinking icon rolls along it too.
    ncCodePanel.start(level);
    chat.insertBefore(div, firstLater());
    if (nearBottom()) chat.scrollTop = chat.scrollHeight;
  }
  function removeThinking() {
    input.placeholder = boxHint;
    chat.removeAttribute('aria-busy');
    aiFace.ncMood('idle');
    clearInterval(thinkTimer);
    clearInterval(hiveTimer);
    if (thinkCmds) { thinkCmds.stop(); thinkCmds = null; }
    if (thinkLive) { thinkLive(); thinkLive = null; }
    if (thinkRoll) { thinkRoll.stop(); thinkRoll = null; }
    if (thinkClock) { thinkClock.stop(); thinkClock = null; }
    ncCodePanel.stop();
    const el = document.getElementById('thinking-indicator');
    if (el) el.remove();
    backToBox();
  }
  // The box keeps the keyboard, but it is not taken from something else being typed in (a message being edited, search).
  function backToBox() {
    const at = document.activeElement;
    if (!at || at === document.body || at === sendBtn) input.focus();
  }
  async function checkStatus() {
    try {
      // Timed. This page had the same bug the React app did: setInterval
      // around an untimed fetch, so a stalled backend accumulated requests
      // that never completed until the browser's per-host connection budget
      // was gone and the page could no longer send a chat message either.
      const res = await fetch('/api/status', { signal: AbortSignal.timeout(2500) });
      const data = await res.json();
      if (data.running) {
        statusDot.className = 'online';
        statusDot.setAttribute('aria-label', 'System status: Online');
        statusText.textContent = 'Online';
      } else {
        statusDot.className = 'offline';
        statusDot.setAttribute('aria-label', 'System status: Offline');
        statusText.textContent = 'Offline';
      }
    } catch {
      statusDot.className = 'offline';
      statusDot.setAttribute('aria-label', 'System status: Offline');
      statusText.textContent = 'Disconnected';
    }
  }
  // One turn at a time. A visual can fire an event while the last answer is still on its way; that event is
  // dropped (the panel is told it is busy) rather than queued behind a screen the user has already moved past.
  let inFlight = false;
  // Sending while the AI works: what is sent then goes into the chat at once and waits its turn, in the order it was
  // sent. Each is its own turn with its own answer, and an answer is put under the message it answers, above the ones
  // still waiting. A waiting message can be edited or deleted; its turn starts with what it says then.
  const later = new Set(); // sent while the AI writes: the answer being written goes above these
  const goLater = [];      // "/go" sent while the AI writes: who writes next
  const files = new Map(); // a waiting message -> its files on their way up
  let adding = Promise.resolve(), addingNow = 0;
  function firstLater() {
    const e = chatHistory.find((x) => later.has(x));
    return e ? findDiv(e.id) : null;
  }
  /** Puts what the AI wrote in the chat: at the end, or above what was sent while it wrote. */
  function placeReply(entry) {
    const at = chatHistory.findIndex((x) => later.has(x));
    chatHistory.splice(at < 0 ? chatHistory.length : at, 0, entry);
    addMessage('ai', entry.content, entry.time, entry, firstLater());
  }
  /** In a chat with several people, what was sent while an AI wrote is read by the next one. */
  function allRead() { later.forEach((e) => { if (e.status !== 'waiting') later.delete(e); }); }
  function nextInLine() {
    if (inFlight) return;
    const next = chatHistory.find((e) => e.status === 'waiting');
    if (next) {
      const div = findDiv(next.id);
      if (!div || !div.querySelector('.edit-area')) runTurn(next);
    } else if (goLater.length) runGo(goLater.shift());
  }
  function emptyBox(sent) { if (input.value === sent) { input.value = ''; fitInput(); saveDraft(); } }
  // What /stop ends: { turn } is the id the server knows the reply by; no more AIs of a "/go all" start once it is stopped.
  let run = null;
  let boxHint = input.placeholder;
  function beginRun() { run = { turn: newTurnId(), stopped: false }; return run; }
  function newTurnId() { return 't' + Date.now().toString(36) + '-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); }
  async function stopRun() {
    input.value = ''; fitInput(); saveDraft();
    if (!run) { if (!window.ncHive || !ncHive.stop()) ncChat.toast('Nothing is running.'); return; }
    if (run.stopped) return;
    run.stopped = true;
    ncChat.toast('Stopped.');
    try { await fetch('/api/chat/stop', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ turn: run.turn }) }); }
    catch (e) { ncChat.toast('Could not reach the server to stop it.'); }
  }
  // Several people in the chat (interface/people-chat.ts): a message is only added to it, from the side you are on.
  // Files go up now and wait with their message for the next /go.
  function addToChat(msg, typed) {
    if (ncUploads.pending() > 0 && ncChats.incognito()) { ncChat.toast('Incognito chats take words only: a file would be written to disk.'); return; }
    const from = ncPeople.from(), role = ncPeople.role(), quoted = replyTo, up = ncUploads.take(), added = ncContext.take();
    replyTo = null; showReplying();
    emptyBox(typed);
    addingNow++;
    // One after the other, so a message with a big file still comes before the one sent after it.
    adding = adding.then(async () => {
      try {
        const attachments = await up;
        const at = Date.now();
        const entry = {role, from, content: msg, time: new Date(at).toLocaleTimeString(), at, id: newId()};
        if (attachments) entry.attachments = attachments;
        if (added.context.length) entry.context = added.context;
        if (quoted) entry.replyTo = quoted;
        if (inFlight) later.add(entry);
        chatHistory.push(entry);
        addMessage('user', msg, entry.time, entry);
        save();
      } catch (e) {
        addMessage('error', 'Error: ' + (e && e.message || 'the file could not be sent'));
        if (!input.value) { input.value = typed; fitInput(); saveDraft(); }
      } finally { addingNow--; backToBox(); }
    });
    up.catch(() => {}); // shown above, when its turn to be added comes
  }
  // "/go": each of these AIs writes one message, one after the other, having read the whole chat.
  async function runGo(ais) {
    inFlight = true;
    const mine = beginRun();
    ncVisuals.setBusy(true);
    try {
      for (const ai of ais) {
        await adding;
        if (mine.stopped) break;
        mine.turn = newTurnId();
        allRead();
        addThinking(ai.name, mine.turn);
        const lines = chatHistory.filter((e) => e.status !== 'waiting').map((e) => ({
          id: ncPeople.writer(e).id, name: ncPeople.writer(e).name, attachments: e.attachments, context: e.context,
          text: (e.replyTo ? '(answering ' + (e.replyTo.who === 'You' ? 'User' : e.replyTo.who) + ': "' + e.replyTo.text + '") ' : '') + ncVisuals.plain(e.content)
        }));
        const res = await fetch('/api/chat/go', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ people: ncPeople.all(), as: ai.id, lines, turn: mine.turn, timeLimitMs: limitMs() || undefined }) });
        const data = await res.json();
        removeThinking();
        if (data.stopped && !data.response) break;
        if (!data.response) { addMessage('error', 'Error: ' + (data.error || 'no reply')); break; }
        const at = Date.now();
        const entry = {role: 'assistant', from: {id: ai.id, name: ai.name}, content: data.response, time: new Date(at).toLocaleTimeString(), at, id: newId(), details: {madeBy: {writer: 'open-model', model: data.model}}};
        if (data.stopped) entry.stopped = true;
        placeReply(entry);
        save();
        if (document.hidden) { unread++; document.title = '(' + unread + ') ' + baseTitle; }
      }
      guessLimit();
    } catch (e) {
      removeThinking();
      addMessage('error', 'Error: Unable to reach server');
    } finally { inFlight = false; run = null; allRead(); ncVisuals.setBusy(false); backToBox(); nextInLine(); }
  }
  // again: a message that was not delivered, sent once more with its quote and its files.
  function sendMessage(msg, visualEvent, again) {
    const typed = msg;
    // It ends the answer being written. Messages waiting behind it get their turn.
    if (!visualEvent && ncPeople.readStop(msg)) { stopRun(); return; }
    // Passwords leave the message here, before it is shown, saved or sent, unless "Send it anyway" is on.
    const anyway = !visualEvent && (again ? !!again.secretsOk : ncSecrets.anyway());
    if (!visualEvent && !anyway) {
      const safe = ncSecrets.clean(msg);
      if (safe.hidden) { ncSecrets.keep(msg); msg = safe.text; }
    }
    const hasFiles = !visualEvent && !(again && again.attachments) && ncUploads.pending() > 0;
    const wait = inFlight || chatHistory.some((e) => e.status === 'waiting');
    const added = visualEvent || again ? {context: 0, tools: 0} : ncContext.pending();
    if (added.tools && !msg.trim()) { ncChat.toast('Say what the tool should do.'); return; }
    if (hasFiles && !msg.trim()) msg = 'Here is what I attached.';
    if (added.context && !msg.trim()) msg = 'Read what I added.';
    if (!msg.trim() || (visualEvent && wait)) return;
    const go = visualEvent ? null : ncPeople.readGo(msg);
    if (go) {
      if (go.error) { ncChat.toast(go.error); return; }
      emptyBox(typed);
      if (inFlight) { goLater.push(go.ais); ncChat.toast('/go is next, after this answer'); } else runGo(go.ais);
      return;
    }
    if (added.tools && ncPeople.on()) { ncChat.toast('In a chat with several people nothing runs but /go. Remove the tool to send this.'); return; }
    if (added.tools && ncChats.incognito()) { ncChat.toast('Incognito chats use no tools: a tool keeps a record of what it did.'); return; }
    if (ncPeople.on()) { addToChat(msg, typed); return; }
    // The hive's /suggest, /vote and /submit (interface/hive-tools-bar.ts).
    if (!visualEvent && window.ncHive && ncHive.command(msg)) { emptyBox(typed); return; }
    if (hasFiles && ncChats.incognito()) { ncChat.toast('Incognito chats take words only: a file would be written to disk.'); return; }
    const at = Date.now();
    ncSpeak.stop();
    const entry = {role: 'user', content: msg, time: new Date(at).toLocaleTimeString(), at, id: newId(), status: wait ? 'waiting' : 'sent'};
    if (anyway) entry.secretsOk = true;
    if (again) {
      if (again.replyTo) entry.replyTo = again.replyTo;
      if (again.attachments) entry.attachments = again.attachments;
      if (again.context) entry.context = again.context;
      if (again.tools) entry.tools = again.tools;
    } else if (replyTo && !visualEvent) { entry.replyTo = replyTo; replyTo = null; showReplying(); }
    if (added.context || added.tools) {
      const got = ncContext.take();
      if (got.context.length) entry.context = got.context;
      if (got.tools.length) entry.tools = got.tools;
    }
    // The files leave the tray with their message, so the next message does not carry them too.
    if (hasFiles) { const up = ncUploads.take(); up.catch(() => {}); files.set(entry, up); }
    if (wait) later.add(entry);
    chatHistory.push(entry);
    addMessage('user', msg, entry.time, entry);
    save();
    if (!visualEvent) emptyBox(typed);
    if (wait && run && run.live && !run.stopped) {
      run.stopped = true;
      fetch('/api/chat/stop', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ turn: run.turn }) }).catch(() => {});
    } else if (wait) hearNow(entry);
    if (!wait) runTurn(entry, visualEvent);
    else chat.scrollTop = chat.scrollHeight;
  }
  // Sent while the AI writes: it stops there and reads this at once. When it is doing something that must not be cut off (a
  // tool, a job in a file, several agents) the server says no, and the message is read right after.
  let hurried = false;
  async function hearNow(entry) {
    if (files.has(entry)) { try { await files.get(entry); } catch (e) { return; } }
    const mine = run;
    if (!mine || mine.stopped || !mine.words || entry.status !== 'waiting') return;
    try {
      const res = await fetch('/api/chat/hear', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ turn: mine.turn }) });
      await res.json();
    } catch (e) { /* it is read after this answer */ }
  }
  /** One turn: a message that is in the chat, and the AI's answer to it. */
  async function runTurn(userEntry, visualEvent) {
    inFlight = true;
    later.delete(userEntry);
    if (window.ncHive) ncHive.clear();
    const mine = beginRun();
    mine.words = !visualEvent;
    ncVisuals.setBusy(true);
    if (userEntry.status === 'waiting') setReceipt(userEntry, 'sent');
    addThinking(undefined, mine.turn);
    const goOn = hurried;
    hurried = false;
    try {
      // Files and folders go up first; the turn then carries their batch.
      if (files.has(userEntry)) {
        try { userEntry.attachments = await files.get(userEntry); }
        catch (e) { throw Object.assign(e, {upload: true}); }
        finally { files.delete(userEntry); }
      }
      if (mine.stopped) { removeThinking(); return; }
      // The code of a panel stays on this page: the server gets "[visual]" in its place, in the message and in
      // the history, and for a panel's event it gets the event itself.
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          message: wireText(userEntry) + (window.ncHarness && ncHarness.promptContext ? ncHarness.promptContext() : ''),
          visuals: ncVisuals.enabled(),
          buttons: true,
          sources: sourceMode !== 'off',
          neurons: Number(neuronsEl.value),
          // A behaviour profile in force sets the Questions dial and the effort, even with Auto on.
          questions: routeAutoEl.checked && !(window.ncHarness && ncHarness.effort() !== undefined) ? null : Number(questionsEl.value),
          // Persistence: the active profile's effort wins; else the slider, unless Auto picks it.
          effort: window.ncHarness && ncHarness.effort() !== undefined ? ncHarness.effort() : routeAutoEl.checked ? undefined : Number(persistenceEl.value),
          auto: routeAutoEl.checked,
          instant: routeInstantEl.checked,
          // The time limit: it must answer in this many ms, counted from now (empty = none).
          timeLimitMs: limitMs() || undefined,
          optimize: routeOptimizeEl.checked && !routeInstantEl.checked,
          split: routeSplitEl.checked && !routeInstantEl.checked,
          mode: ncTeamMode.now(),
          hive: routeHiveEl.checked && !routeInstantEl.checked,
          visualEvent,
          secretsOk: userEntry.secretsOk,
          turn: mine.turn,
          goOn: goOn || undefined,
          attachments: userEntry.attachments,
          context: userEntry.context,
          tools: userEntry.tools,
          history: chatHistory.filter((e) => e.status !== 'waiting').map((e) => ({role: e.role, content: wireText(e)})),
          incognito: window.ncChats ? ncChats.incognito() : false
        })
      });
      const data = await res.json();
      hurried = !!data.stopped && !mine.stopped;
      removeThinking();
      guessLimit(); // the guess learns from this turn
      ncTeamMode.refresh();
      if (data.details && data.details.modeNotUsed) ncChat.toast((ncTeamMode.nameOf(data.details.modeNotUsed) || 'Hive mind') + (ncTeamMode.modelOff() ? ' needs Kimi, which is off. Your own network answered alone.' : ' was not used: Kimi is not ready, or no agent finished. One AI answered.'));
      if (data.response) {
        setReceipt(userEntry, 'read');
        const aiAt = Date.now();
        const aiTime = new Date(aiAt).toLocaleTimeString();
        // The entry is pushed BEFORE the message is rendered, and handed to
        // it: the pen edits this object in place, so it has to be the same
        // object the transcript is saved from.
        // Texting (chat-tools.ts): its extra messages come first, then the answer, quoted as a reply if it chose one.
        const tx = data.texting || null;
        if (tx && window.ncHarness) ncHarness.extraMessages(tx);
        const entry = {role: 'assistant', content: data.response, time: aiTime, at: aiAt, id: newId(), details: data.details, prediction: data.prediction};
        // It stopped by itself to read the next message, or because of /stop.
        if (data.stopped) entry.stopped = mine.stopped ? true : 'next';
        if (tx && window.ncHarness) { const rt = ncHarness.replyFor(tx, userEntry); if (rt) entry.replyTo = rt; }
        placeReply(entry);
        aiFace.ncMood('happy', 2500);
        ncSpeak.say(data.response, { where: 'chat' }).catch(() => {}); // only when reading aloud is on (/voices)
        save();
        if (window.ncHarness) ncHarness.afterReply(tx, userEntry);
        if (document.hidden) { unread++; document.title = '(' + unread + ') ' + baseTitle; }
      } else if (data.stopped) { setReceipt(userEntry, 'read');
      } else if (data.error) { setReceipt(userEntry, 'failed'); addMessage('error', 'Error: ' + data.error, undefined, undefined, firstLater()); aiFace.ncMood('sorry', 5000); }
    } catch (e) {
      removeThinking();
      setReceipt(userEntry, 'failed');
      aiFace.ncMood('sorry', 5000);
      addMessage('error', e && e.upload ? 'Error: ' + e.message : 'Error: Unable to reach server', undefined, undefined, firstLater());
    }
    finally {
      inFlight = false;
      run = null;
      run = null;
      ncVisuals.setBusy(false);
      backToBox();
      nextInLine();
    }
  }
  // "Answer by itself" (screen-page.ts): the AI gets what changed in the shared screen and devices, and may say something.
  ncLive.install({
    say: (text) => ncChat.toast(text),
    free: () => !inFlight && addingNow === 0 && !input.value.trim() && !ncPeople.on() && !ncChats.incognito() && !chatHistory.some((e) => e.status === 'waiting'),
    // The answer, or null when there was nothing to say. A message sent meanwhile ends it: the person goes first.
    run: async (after) => {
      inFlight = true;
      const mine = beginRun();
      mine.live = true;
      addThinking();
      try {
        const res = await fetch('/api/live-stream/answer', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ after, turn: mine.turn, history: chatHistory.map((e) => ({role: e.role, content: wireText(e)})) }) });
        const data = await res.json();
        removeThinking();
        if (data.response && !mine.stopped) {
          const at = Date.now();
          const entry = {role: 'assistant', content: data.response, time: new Date(at).toLocaleTimeString(), at, id: newId(), live: data.about};
          placeReply(entry);
          save();
          if (document.hidden) { unread++; document.title = '(' + unread + ') ' + baseTitle; }
        }
        return data;
      } finally { removeThinking(); inFlight = false; run = null; backToBox(); nextInLine(); }
    },
  });
  // The Visual button and workbench, and the way a panel's events become turns. The label is only what the
  // transcript shows; the server rebuilds the turn from the validated event.
  ncVisuals.install({
    input, sendBtn,
    send: (text) => sendMessage(text),
    onEvent: (name, data) => sendMessage('▸ ' + name + (data === null ? '' : ' ' + JSON.stringify(data)), {name, data})
  });
  ncUploads.install({ area: document.getElementById('input-area'), before: sendBtn });
  // @ adds something to read, + picks a tool, / lists the commands (interface/chat-context.ts).
  ncContext.install({
    input, area: document.getElementById('input-area'),
    can: (where) => where === 'any' || (!ncPeople.on() && (where !== 'hive' || !!(window.ncHive && ncHive.on()))),
    modelOff: () => ncTeamMode.modelOff(),
    chatId: () => { const c = ncChats.current(); return c ? c.id : ''; },
    send: () => sendMessage(input.value),
    say: (text) => ncChat.toast(text)
  });
  // Everything but emoji and Send goes behind the plus button (interface/chat-plus.ts).
  ncPlus.install({ area: document.getElementById('input-area'), before: sendBtn, list: (sign) => ncContext.press(sign) });
  const clearChat = () => {
    if (confirm('Clear chat history?')) {
      chat.innerHTML = '';
      lastDayKey = null;
      chatHistory = [];
      later.clear();
      goLater.length = 0;
      save();
      addMessage('system', 'Chat cleared.');
    }
  };
  sendBtn.addEventListener('click', () => sendMessage(input.value));
  clearBtn.addEventListener('click', clearChat);
  // Enter sends, Shift+Enter starts a new line, Escape drops a reply, Up in an empty box edits your last message.
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(input.value); return; }
    if (e.key === 'Escape' && replyTo) { e.preventDefault(); replyTo = null; showReplying(); return; }
    if (e.key === 'ArrowUp' && !input.value) {
      for (let i = chatHistory.length - 1; i >= 0; i--) {
        if (ncPeople.on() ? ncPeople.writer(chatHistory[i]).id !== ncPeople.side().id : chatHistory[i].role !== 'user') continue;
        const d = findDiv(chatHistory[i].id);
        const edit = d && [...d.querySelectorAll('.nc-tools button')].find((b) => b.textContent === 'Edit');
        if (edit) { e.preventDefault(); edit.click(); }
        break;
      }
    }
  });
  // The box grows with what you type, up to a few lines, and keeps an unsent draft across reloads.
  function fitInput() {
    ncSecrets.typed(input.value);
    input.style.height = 'auto';
    const h = Math.min(160, Math.max(46, input.scrollHeight + 2));
    input.style.height = h + 'px';
    input.classList.toggle('multi', h > 48);
  }
  // An incognito chat's draft is not kept either: nothing typed there touches storage.
  // Nor is one with a password in it.
  function saveDraft() { try { if (input.value && !ncSecrets.clean(input.value).hidden && !(window.ncChats && ncChats.incognito())) localStorage.setItem('nc_draft', input.value); else localStorage.removeItem('nc_draft'); } catch (e) { /* not kept */ } }
  try { const d = localStorage.getItem('nc_draft'); if (d) input.value = d; } catch (e) { /* storage blocked */ }
  let typedAt = 0;
  input.addEventListener('input', () => { typedAt = Date.now(); fitInput(); saveDraft(); });
  fitInput();
  // Paste a picture or file straight into the box to attach it.
  input.addEventListener('paste', (e) => {
    const files = e.clipboardData && e.clipboardData.files;
    if (!files || !files.length) return;
    ncUploads.addFiles(files);
    if (!e.clipboardData.getData('text')) e.preventDefault();
  });
  // The emoji button, just before Send.
  document.getElementById('input-area').insertBefore(ncChat.emojiButton(input), sendBtn);
  // Search the conversation: messages that do not match are hidden, matches are marked, Enter jumps between them.
  (function () {
    const btn = document.getElementById('search-btn');
    const bar = document.getElementById('nc-search');
    const box = document.getElementById('nc-search-input');
    const count = document.getElementById('nc-search-count');
    let hits = [], at = -1;
    function run() {
      const q = box.value.trim().toLowerCase();
      hits = [];
      at = -1;
      chat.querySelectorAll('.message, .nc-day').forEach((d) => {
        if (d.classList.contains('nc-day')) { d.classList.toggle('nc-search-miss', !!q); return; }
        ncChat.unhighlight(d);
        const text = (d.ncText ? d.ncText() : d.textContent).toLowerCase();
        const hit = !q || text.includes(q);
        d.classList.toggle('nc-search-miss', !hit);
        if (q && hit) { hits.push(d); ncChat.highlight(d, q); }
      });
      count.textContent = q ? (hits.length ? hits.length + (hits.length === 1 ? ' match' : ' matches') : 'No matches') : '';
    }
    function open(show) {
      bar.hidden = !show;
      btn.setAttribute('aria-expanded', String(show));
      if (show) { box.focus(); box.select(); run(); }
      else { box.value = ''; run(); chat.scrollTop = chat.scrollHeight; }
    }
    btn.addEventListener('click', () => open(bar.hidden));
    document.getElementById('nc-search-close').addEventListener('click', () => { open(false); btn.focus(); });
    box.addEventListener('input', run);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); open(false); btn.focus(); }
      if (e.key === 'Enter' && hits.length) {
        e.preventDefault();
        at = (at + (e.shiftKey ? hits.length - 1 : 1)) % hits.length;
        hits[at].scrollIntoView({ block: 'center', behavior: 'smooth' });
        hits[at].classList.remove('nc-flash'); void hits[at].offsetWidth; hits[at].classList.add('nc-flash');
        count.textContent = (at + 1) + ' of ' + hits.length;
      }
    });
    // Ctrl+F (or Cmd+F) opens it while the chat page has focus.
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); open(true); }
    });
  })();
  // Self-scheduling, not setInterval: the gap is measured from when a check
  // FINISHES, so a slow response delays the next one instead of overlapping.
  (async function pollStatus() {
    for (;;) {
      await checkStatus();
      await new Promise(r => setTimeout(r, 3000));
    }
  })();
  ncPeople.install({
    chat,
    entries: () => chatHistory,
    busy: () => inFlight || addingNow > 0,
    save,
    hint: (text) => { boxHint = text || 'Type a message...'; input.placeholder = boxHint; },
    relook: () => { chatHistory.forEach((e) => { const d = findDiv(e.id); if (d) ncPeople.dress(d, e); }); },
  });
  renderAll();
  // The one chat list: which chat is on screen, its groups, pins, locks, hidden chats and incognito.
  ncChats.install({
    get: () => chatHistory,
    set: (entries, people) => {
      chatHistory = entries;
      // The page was closed before their turn came. Not sent by itself now: Retry does.
      entries.forEach((e) => { if (e.status === 'waiting') e.status = 'failed'; });
      replyTo = null; showReplying(); ncPeople.set(people); renderAll(); input.focus();
    },
    people: () => ncPeople.get(),
    keepHistory: () => keepHistory,
    busy: () => inFlight || addingNow > 0,
    typing: () => !!input.value.trim() && Date.now() - typedAt < 60000,
    // An incognito chat was deleted for its age: what the page still holds of it beside the messages goes too.
    forget: () => {
      input.value = ''; fitInput(); saveDraft();
      later.clear(); goLater.length = 0; files.clear();
      ncContext.take();
      if (window.ncHive) ncHive.clear();
      const ideas = document.getElementById('nc-ideas-list');
      if (ideas) ideas.textContent = '';
    },
  });
  // The side panel for working together (interface/collab-panel.ts). Its buttons leave what is in the box alone.
  ncCollab.install({
    go: (who) => sendMessage('/go ' + who),
    stop: () => { const typed = input.value; stopRun(); input.value = typed; fitInput(); saveDraft(); }
  });
  // The Studio beside the chat (interface/studio-panel.ts): a piece goes with the next message, and a reply into a piece.
  ncStudioPanel.install({
    ask: (p) => { const it = { kind: 'studio', id: p.id, label: p.name }; if (!ncContext.has('@', it)) ncContext.toggle('@', it); input.focus(); },
    lastReply: () => { const last = chatHistory.filter((m) => m.type === 'ai').pop(); return last ? ncVisuals.plain(last.content) : ''; }
  });
</script>
<script>${HARNESS_CLIENT_JS}</script>
<script>${HIVE_BAR_CLIENT_JS}</script>
</body>
</html>`;
