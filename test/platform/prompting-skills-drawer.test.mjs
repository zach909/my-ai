import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api } from './helpers.mjs';

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv?.stop(); });


test('chat header exposes the searchable prompting-skills drawer and date-aware prompts', async () => {
  const r = await api(srv.url, '/');
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.match(r.text, /id="nc-skills-toggle"/, 'the single plus entry point is in the header');
  assert.match(r.text, /id="nc-skills-drawer"/, 'the Show more drawer is present');
  assert.match(r.text, /Search skills in the store/, 'the drawer has store search');
  assert.match(r.text, /Appearing automatically for your date/, 'date-aware skills are surfaced');
  assert.match(r.text, /Random personality/, 'random character prompts are available');
  assert.match(r.text, /Nothing runs until you send a message/, 'skills never auto-run');
});
