#!/usr/bin/env node
/**
 * phone.mjs -- `node --run phone`: `node --run dev`, but phones on the same network can open it too.
 *
 * It binds every network address instead of only this computer's own, so the server asks for a password (the first
 * time, the setup code it prints). The addresses to open are printed once it is listening. Meant for a home network:
 * the connection is plain http. docs/IPHONE.md has the steps for putting it on an iPhone's Home Screen.
 *
 * `--quiet` and `--stop` work as they do for the other run commands (scripts/quiet.mjs).
 */
import { runQuietlyIfAsked } from './quiet.mjs';

await runQuietlyIfAsked({ name: 'phone', self: import.meta.url });
process.env.NEUROCLAW_WEB_HOST ||= '0.0.0.0';
await import('./dev.mjs');
