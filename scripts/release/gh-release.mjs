/**
 * The few GitHub release calls the weights workflows need, with Node's own
 * fetch: find or make a release, list its files, upload one (replacing a file
 * of the same name), download one. Needs GITHUB_TOKEN and GITHUB_REPOSITORY.
 */
import { readFileSync } from 'node:fs';

export function releases({ repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, log = console.log } = {}) {
  if (!repo || !token) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are needed to publish');
  const api = async (method, url, body, headers = {}) => {
    const res = await fetch(url.startsWith('http') ? url : `https://api.github.com/repos/${repo}${url}`, {
      method, body, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', ...headers },
    });
    if (!res.ok && res.status !== 404) throw new Error(`${method} ${url}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res.status === 404 ? null : res.status === 204 ? {} : res.json();
  };
  const retry = async (what, fn) => {
    for (let attempt = 1; ; attempt++) {
      try { return await fn(); } catch (err) {
        if (attempt >= 5) throw err;
        log(`${what}: ${err.message}; trying again`);
        await new Promise((r) => setTimeout(r, 5000 * attempt));
      }
    }
  };
  return {
    /** The release for `tag`, made (as a pre-release on the default branch, so the tag never points at workflow files the repo no longer has) when missing. Safe when many jobs race to make it. */
    async ensure(tag, { name, body } = {}) {
      let rel = await api('GET', `/releases/tags/${tag}`);
      if (rel) return rel;
      try {
        rel = await api('POST', '/releases', JSON.stringify({ tag_name: tag, name: name ?? tag, body: body ?? '', prerelease: true }), { 'content-type': 'application/json' });
      } catch (err) {
        rel = await api('GET', `/releases/tags/${tag}`);
        if (!rel) throw err;
      }
      return rel;
    },
    async assets(rel) {
      const out = [];
      for (let page = 1; ; page++) {
        const got = await api('GET', `/releases/${rel.id}/assets?per_page=100&page=${page}`);
        out.push(...got);
        if (got.length < 100) return out;
      }
    },
    async upload(rel, file, name, existing) {
      const old = (existing ?? await this.assets(rel)).find((a) => a.name === name);
      if (old) await api('DELETE', `/releases/assets/${old.id}`);
      const bytes = readFileSync(file);
      await retry(`upload ${name}`, () => api('POST', `https://uploads.github.com/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(name)}`, bytes, { 'content-type': 'text/plain' }));
      log(`uploaded ${name} (${(bytes.length / 1e9).toFixed(2)} GB)`);
    },
    async download(asset) {
      return retry(`download ${asset.name}`, async () => {
        const res = await fetch(asset.url, { headers: { authorization: `Bearer ${token}`, accept: 'application/octet-stream' }, redirect: 'follow' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
      });
    },
  };
}
