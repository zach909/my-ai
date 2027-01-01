/** Every page that is only a page, one plugin each, so a page can be turned off or replaced by itself. */
import { ACCOUNTS_PAGE } from '../accounts-page.js';
import { AVATAR_HTML } from '../avatar.js';
import { AVATAR_MOODS, avatarFile, type AvatarMood } from '../avatar-character.js';
import { COMMONS_PAGE } from '../commons-page.js';
import { EDITOR_PAGE } from '../editor-page.js';
import { HIVE_PAGE } from '../hive-page.js';
import { HTML_TEMPLATE } from '../chat-page.js';
import { LEARN_TASK_PAGE } from '../learn-task-page.js';
import { SETTINGS_PAGE } from '../platform/settings-page.js';
import { SHARING_PAGE } from '../sharing-page.js';
import { WEIGHTS_PAGE } from '../weights-page.js';
import { appVersion } from '../platform/version.js';
import { pillPage } from '../pill-page.js';
import type { ServerPlugin } from '../server-plugins.js';

export const pagePlugins: ServerPlugin[] = [
  {
    id: 'settings-page',
    description: 'The Settings page.',
    order: 220,
    routes: [
    // ── Settings page, app info, shared settings, update status, install files ──
    // See interface/platform/. /app/settings used to be a React route that could
    // not be rebuilt and overflowed on phones; it now opens the same page.
    {
      match: (pathname, method) => (pathname === '/settings' || pathname === '/app/settings') && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => {
        server.sendHtml(res, SETTINGS_PAGE);
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'accounts-page',
    description: 'The accounts page.',
    guarded: true,
    order: 221,
    routes: [
    // ── Accounts ────────────────────────────────────────────────────────
    {
      match: (pathname, method) => pathname === '/accounts' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, ACCOUNTS_PAGE);
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'sharing-page',
    description: 'The sharing page.',
    order: 222,
    routes: [
    // ── Hosted mode: an account's tokens for the full AI on this computer ──

    // ── Logging in ──────────────────────────────────────────────────────

    // Data donor, lending and borrowing compute, and apps: one page, behind the normal gate.
    {
      match: (pathname, method) => pathname === '/sharing' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, SHARING_PAGE);
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'hive-page',
    description: 'The hive page.',
    order: 223,
    routes: [
    // The network as one sphere with a tentacle per net skill.
    {
      match: (pathname, method) => pathname === '/hive' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, HIVE_PAGE);
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'learn-task-page',
    description: 'The page for learning a task.',
    order: 224,
    routes: [
    // Learning a task: give it a task, read the research report, see the skill it installed. Same gate.
    {
      match: (pathname, method) => pathname === '/learn-task' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, LEARN_TASK_PAGE);
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'commons-page',
    description: 'The Commons page.',
    order: 225,
    routes: [
    // Points, the leaderboard, projects and the hive: one page, same gate.
    {
      match: (pathname, method) => pathname === '/commons' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, COMMONS_PAGE);
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'editor-page',
    description: 'The editor page.',
    order: 226,
    routes: [
    // The editor for every text file the agent can edit: same gate.
    {
      match: (pathname, method) => pathname === '/editor' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, EDITOR_PAGE);
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'weights-page',
    description: 'The weights page.',
    order: 227,
    routes: [
    // The net maker, net skill maker, weight editor and compiler: one page, same gate.
    {
      match: (pathname, method) => pathname === '/weights' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, WEIGHTS_PAGE);
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'pill-page',
    description: 'The Ctrl+Alt+Space popup.',
    order: 228,
    routes: [
    // The popup that Ctrl+Alt+Space brings up on the desktop (scripts/popup.mjs): a chat box with nothing around it.
    {
      match: (pathname, method) => pathname === '/pill' && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => {
        server.sendHtml(res, pillPage());
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'avatar-page',
    description: 'The avatar.',
    order: 229,
    routes: [
    {
      match: (pathname, method) => pathname === '/avatar' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, AVATAR_HTML);
        return true;
      },
    },
    // The portrait as a picture: /avatar.svg, or another face with ?mood=happy.
    {
      match: (pathname, method) => pathname === '/avatar.svg' && (method === 'GET' || method === 'HEAD'),
      handle: async ({ req, res }) => {
        const asked = new URL(req.url || '/', 'http://localhost').searchParams.get('mood') as AvatarMood;
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
        res.end(req.method === 'HEAD' ? undefined : avatarFile(AVATAR_MOODS.includes(asked) ? asked : 'idle'));
        return true;
      },
    },
    ],
    start: () => undefined,
  },
  {
    id: 'chat-page',
    description: 'The chat page: the app\'s home.',
    order: 230,
    routes: [
    {
      match: (pathname, method) => pathname === '/' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendHtml(res, HTML_TEMPLATE.replace('__APP_VERSION__', appVersion()));
        return true;
      },
    },
    ],
    start: () => undefined,
  },
];
