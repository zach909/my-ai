import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api } from './helpers.mjs';

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv?.stop(); });

test('chat header provides the searchable prompting skills store and date-aware icons', async () => {
  const page = await api(srv.url, '/');
  assert.equal(page.status, 200, page.text.slice(0, 200));
  assert.match(page.text, /id="nc-skills-open"/, 'one plus button opens the skills drawer');
  assert.match(page.text, /id="nc-skills-drawer"/, 'the Show more drawer is present');
  assert.match(page.text, /Search the Skill Store/, 'the drawer has a store search field');
  assert.match(page.text, /nc-seasonal-skills/, 'date-aware icons are placed in the header');
  assert.match(page.text, /Random personality/, 'a random personality action is available');
  assert.match(page.text, /Year in Review/, 'a year-aware prompt appears around New Year');
  assert.match(page.text, /promptContext/, 'activated skill instructions are added to chat context');
  assert.match(page.text, /scheduleDateRefresh/, 'date-aware icons refresh after local midnight');
});

test('prompting skills and published store catalogue are available to the drawer', async () => {
  const skills = await api(srv.url, '/api/prompting-skills');
  assert.equal(skills.status, 200, skills.text);
  assert.ok(Array.isArray(skills.json.builtIn));
  const store = await api(srv.url, '/api/store');
  assert.equal(store.status, 200, store.text);
  assert.ok(store.json.catalog && Array.isArray(store.json.catalog.prompting));
});
