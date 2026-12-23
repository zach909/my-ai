/** Plugin "login-routes". The login page and the shared password for reaching this computer from another device. */
import { ACCOUNTS_PAGE } from '../accounts-page.js';
import { MIN_PASSWORD_LENGTH, RemoteAccessError, SESSION_COOKIE, SESSION_TTL_MS, readCookie } from '../../models && skills/core/remote-access.js';
import { getAccounts } from '../../models && skills/core/accounts.js';
import { isAuthPublicRoute } from '../server-kit.js';
import type { ServerPlugin } from '../server-plugins.js';

export const loginRoutes: ServerPlugin = {
  id: 'login-routes',
  description: 'The login page and the shared password for reaching this computer from another device.',
  guarded: true,
  order: 118,
  routes: [
    {
      match: (pathname, method) => pathname === '/login' && method === 'GET',
      isPublic: (pathname, method) => isAuthPublicRoute(pathname, method),
      handle: async ({ server, res }) => {
        // Once there is an admin, everyone logs in with an account.
        server.sendHtml(res, getAccounts().hasAdmin() ? ACCOUNTS_PAGE : server.loginPage());
        return true;
      },
    },
    // What the login page needs to know before anyone has typed anything:
    // whether this instance has a password at all (so it can show "set one"
    // rather than "enter it"), and whether the caller is already logged in.
    {
      match: (pathname, method) => pathname === '/api/auth/status' && method === 'GET',
      handle: async ({ server, req, res }) => {
        server.sendJson(res, {
          passwordSet: server.remoteAccess.isSet(),
          loggedIn: await server.isRemotelyAuthorized(req),
          onThisMachine: server.isFromThisMachine(req),
          needsSetupCode: !server.remoteAccess.isSet() && !server.isFromThisMachine(req),
          minPasswordLength: MIN_PASSWORD_LENGTH,
        });
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/auth/login' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const body = await server.parseBody(req) as Record<string, unknown> | null;
        const password = typeof body?.password === 'string' ? body.password : '';
        if (!server.remoteAccess.isSet()) {
          server.sendJson(res, { error: 'No password has been set on this instance yet.' }, 400);
          return true;
        }
        if (!(await server.remoteAccess.check(password))) {
          // One message for both "no such password" and "wrong password", and
          // no timing shortcut: check() hashes before comparing either way.
          server.sendJson(res, { error: 'Wrong password.' }, 401);
          return true;
        }
        const token = server.remoteAccess.openSession();
        server.setSecurityHeaders(res);
        res.setHeader('Set-Cookie',
          `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ loggedIn: true }));
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/auth/logout' && method === 'POST',
      handle: async ({ server, req, res }) => {
        server.remoteAccess.closeSession(readCookie(req.headers.cookie, SESSION_COOKIE));
        server.setSecurityHeaders(res);
        res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ loggedIn: false }));
        return true;
      },
    },
    // Set the password, or change it. Who is allowed is decided here rather
    // than in the store, which knows nothing about requests: someone at the
    // machine itself, someone holding the setup code from its console, or
    // someone who can already prove they know the current password.
    {
      match: (pathname, method) => pathname === '/api/auth/password' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const body = await server.parseBody(req) as Record<string, unknown> | null;
        const password = typeof body?.password === 'string' ? body.password : '';
        const alreadySet = server.remoteAccess.isSet();
        const authorised = alreadySet
          ? server.isFromThisMachine(req) ||
            await server.isRemotelyAuthorized(req) ||
            (typeof body?.current === 'string' && await server.remoteAccess.check(body.current))
          : server.isFromThisMachine(req) || server.remoteAccess.checkSetupCode(body?.setupCode);
        try {
          await server.remoteAccess.set(password, authorised);
        } catch (err) {
          const message = err instanceof RemoteAccessError ? err.message : 'Could not set the password.';
          server.sendJson(res, { error: message }, authorised ? 400 : 403);
          return true;
        }
        // Setting a password is what ends setup mode -- the instance is claimed,
        // and everything else can start answering.
        server.setupOnly = false;
        // Straight into a session, so nobody has to type it twice.
        const token = server.remoteAccess.openSession();
        server.setSecurityHeaders(res);
        res.setHeader('Set-Cookie',
          `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ passwordSet: true, loggedIn: true }));
        return true;
      },
    },
  ],
  start: () => undefined,
};
