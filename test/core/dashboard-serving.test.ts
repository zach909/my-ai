import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolveDashboardFile } from '../../interface/web-server.js';

// A built dashboard laid out the way the build writes it. The real dist/app needs the React build tools, which
// are no longer in package.json, so the layout is made here instead of depending on a build that cannot run.
const dist = mkdtempSync(path.join(tmpdir(), 'nc-dash-'));
for (const f of ['app/index.html', 'app/store/index.html', 'interface/main.js', 'interface/web-server.js']) {
  mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
  writeFileSync(path.join(dist, f), '');
}
const rel = (p: string | null) => (p ? path.relative(dist, p).split(path.sep).join('/') : null);

describe('dashboard file serving', () => {
  it('maps prerendered routes to their index.html', () => {
    expect(rel(resolveDashboardFile('/app/store', dist))).toBe('app/store/index.html');
    expect(rel(resolveDashboardFile('/app', dist))).toBe('app/index.html');
  });
  it('falls back to the section entry for client-side routes', () => {
    expect(rel(resolveDashboardFile('/app/chat/some-thread', dist))).toBe('app/index.html');
  });
  it('serves built assets', () => {
    expect(resolveDashboardFile('/assets/does-not-exist.js', dist)).toBeNull();
  });
  it('never reaches the compiled backend or leaves dist/', () => {
    for (const p of ['/interface/web-server.js', '/app/../interface/main.js', '/assets/..%2F..%2Fpackage.json', '/app/%2e%2e/interface/main.js', '/app/..%5Cinterface', '/dist/interface/main.js', '/app/\0']) {
      expect(resolveDashboardFile(p, dist)).toBeNull();
    }
  });
});
