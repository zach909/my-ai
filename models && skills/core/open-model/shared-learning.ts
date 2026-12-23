/**
 * Shared learning: people teach Kimi on their own computers, and what it
 * learned reaches everyone through this repository on GitHub.
 *
 * What travels is a net skill's numbers (the added-on neurons and their gate,
 * net-skills.ts), never chat text: a shared skill file holds the model it was
 * made on, its sizes, its scores and its weights, and nothing else. It still
 * comes from the person's own talk, so a trained skill can carry what they
 * said (a name, a fact) in its numbers: sharing is off unless they turn it on
 * (NEUROCLAW_SHARE_LEARNING=on) or share one skill by hand.
 *
 *   share:   a skill becomes shared-skills/<model>/<name>-<hash>.txt in a pull
 *            request to this repo (their own GitHub token; from a fork when
 *            they are not the owner). The repo's check (shared-skills.yml)
 *            refuses anything that is not a well-formed skill file.
 *   receive: every install reads shared-skills/<model>/ (public, no token) and
 *            installs a skill only after scoring it itself: plain text must not
 *            get worse by more than 0.02 nats per piece with the skill on (the
 *            same guard the repeat loop uses), so a bad or poisoned skill is
 *            left out. NEUROCLAW_SHARED_SKILLS=off stops receiving.
 *
 * The base weights stay frozen and are never shared back; only these small
 * networks are. GitHub's own machines check the files' form; they cannot run
 * the big Kimis, so the quality check runs on each computer that installs.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { GENERAL_TEXT, NetSkill, listNetSkills, saveNetSkill, netSkillsDir, attachNetSkills, type NetSkillInfo } from "./net-skills.js";
import type { OpenModel } from "./model.js";

export const SHARED_FORMAT = "neuroclaw-shared-skill 1";
export const SHARED_DIR = "shared-skills";
/** Largest added-on network a shared file may hold. */
export const MAX_HIDDEN = 512;
/** How much worse plain text may score with a shared skill on before it is refused. */
export const MAX_GENERAL_HARM = 0.02;

function weightsRepo(): string {
  return process.env.NEUROCLAW_WEIGHTS_REPO || "zach909/my-ai";
}

function b64(v: Float32Array): string {
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64");
}

function unb64(s: string, n: number, what: string): Float32Array {
  const b = Buffer.from(s, "base64");
  if (b.length !== n * 4) throw new Error(`${what}: ${b.length / 4} numbers, expected ${n}`);
  const v = new Float32Array(n);
  new Uint8Array(v.buffer).set(b);
  for (let i = 0; i < n; i++) if (!Number.isFinite(v[i]) || Math.abs(v[i]) > 1e4) throw new Error(`${what}: number ${i} is ${v[i]}`);
  return v;
}

/** A skill as one shareable text file: its numbers and scores, no words from the chat it came from. */
export function packSharedSkill(skill: NetSkill, modelId: string): { name: string; text: string } {
  const { dim, hidden, baseLoss, skillLoss, rounds } = skill.info;
  if (skill.info.own) throw new Error(`"${skill.info.name}" reads one of this computer's own AIs, so it means nothing on another one`);
  const body = [`w1 ${b64(skill.w1)}`, `b1 ${b64(skill.b1)}`, `w2 ${b64(skill.w2)}`, `gate ${b64(skill.g)}`];
  const hash = createHash("sha256").update(body.join("\n")).digest("hex");
  const text = [SHARED_FORMAT, `model ${modelId}`, `dim ${dim}`, `hidden ${hidden}`, `baseLoss ${baseLoss}`, `skillLoss ${skillLoss}`, `rounds ${rounds}`, `sha256 ${hash}`, ...body].join("\n") + "\n";
  return { name: `skill-${hash.slice(0, 16)}.txt`, text };
}

/** Read a shared skill file strictly. Throws on anything that is not exactly a skill. */
export function readSharedSkill(text: string, want: { modelId?: string; dim?: number } = {}): { skill: NetSkill; modelId: string; hash: string } {
  if (text.length > 64 * 1024 * 1024) throw new Error("file too large");
  const lines = text.split("\n").filter((l) => l.length > 0);
  if (lines[0] !== SHARED_FORMAT) throw new Error("not a shared skill file");
  const allowed = ["model", "dim", "hidden", "baseLoss", "skillLoss", "rounds", "sha256", "w1", "b1", "w2", "gate"];
  const f: Record<string, string> = {};
  for (const l of lines.slice(1)) {
    const i = l.indexOf(" ");
    const k = i > 0 ? l.slice(0, i) : l;
    if (!allowed.includes(k) || k in f) throw new Error(`unexpected line "${k.slice(0, 40)}"`);
    f[k] = l.slice(i + 1);
  }
  for (const k of allowed) if (!(k in f)) throw new Error(`missing ${k}`);
  const modelId = f.model;
  if (!/^[a-z0-9.-]{1,64}$/.test(modelId)) throw new Error("bad model name");
  const dim = Number(f.dim), hidden = Number(f.hidden);
  if (!Number.isInteger(dim) || dim < 8 || dim > 16384 || !Number.isInteger(hidden) || hidden < 1 || hidden > MAX_HIDDEN) throw new Error("bad sizes");
  if (want.modelId && want.modelId !== modelId) throw new Error(`made on ${modelId}, not ${want.modelId}`);
  if (want.dim && want.dim !== dim) throw new Error(`made for width ${dim}, not ${want.dim}`);
  const hash = createHash("sha256").update([`w1 ${f.w1}`, `b1 ${f.b1}`, `w2 ${f.w2}`, `gate ${f.gate}`].join("\n")).digest("hex");
  if (hash !== f.sha256) throw new Error("weights do not match their hash");
  const info: NetSkillInfo = {
    name: `shared-${hash.slice(0, 12)}`, enabled: true, dim, hidden,
    baseLoss: Number(f.baseLoss), skillLoss: Number(f.skillLoss), rounds: Number(f.rounds) || 0,
    made: new Date().toISOString(), about: `shared through GitHub (${hash.slice(0, 12)})`,
  };
  const skill = new NetSkill(info);
  skill.w1.set(unb64(f.w1, hidden * dim, "w1"));
  skill.b1.set(unb64(f.b1, hidden, "b1"));
  skill.w2.set(unb64(f.w2, dim * hidden, "w2"));
  skill.g.set(unb64(f.gate, dim + 1, "gate"));
  return { skill, modelId, hash };
}

/** Average loss of plain text with the model's current skills (lower is better). */
function generalLoss(model: OpenModel): number {
  let total = 0, n = 0;
  for (const line of GENERAL_TEXT) {
    const ids = model.pieces.encode(line);
    const hs = model.hiddenStates(ids);
    for (let i = 0; i + 1 < ids.length; i++) { total += model.headLoss(hs[i], ids[i + 1], false).loss; n++; }
  }
  return total / Math.max(1, n);
}

/**
 * Install a shared skill only if this computer's own check passes: plain text
 * must not score worse than MAX_GENERAL_HARM with it switched on.
 */
export function installSharedSkill(model: OpenModel, modelDir: string, modelId: string, text: string, log: (s: string) => void = () => {}): { installed: boolean; why: string; hash?: string } {
  let read;
  try { read = readSharedSkill(text, { modelId, dim: model.config.dim }); } catch (err) { return { installed: false, why: (err as Error).message }; }
  const { skill, hash } = read;
  if (listNetSkills(modelDir).some((s) => s.info.name === skill.info.name)) return { installed: false, why: "already installed", hash };
  const before = model.netSkills;
  const base = generalLoss(model);
  model.netSkills = [...before, skill];
  model.resetCache();
  const withIt = generalLoss(model);
  model.netSkills = before;
  model.resetCache();
  if (!(withIt <= base + MAX_GENERAL_HARM)) return { installed: false, why: `plain text got worse (${base.toFixed(3)} -> ${withIt.toFixed(3)})`, hash };
  saveNetSkill(modelDir, skill);
  attachNetSkills(model, modelDir);
  log(`installed shared skill ${hash.slice(0, 12)} (plain text ${base.toFixed(3)} -> ${withIt.toFixed(3)})`);
  return { installed: true, why: "passed the check", hash };
}

/** Skills shared for this model on GitHub, installed after this computer checks each one. Remembers what it has seen. */
export async function receiveSharedSkills(model: OpenModel, modelDir: string, modelId: string, opts: { log?: (s: string) => void; fetchImpl?: typeof fetch; repo?: string } = {}): Promise<{ installed: number; refused: number }> {
  const log = opts.log ?? (() => {});
  if (process.env.NEUROCLAW_SHARED_SKILLS === "off") return { installed: 0, refused: 0 };
  const f = opts.fetchImpl ?? fetch;
  const repo = opts.repo ?? weightsRepo();
  const res = await f(`https://api.github.com/repos/${repo}/contents/${SHARED_DIR}/${modelId}`, { headers: { accept: "application/vnd.github+json" } });
  if (res.status === 404) return { installed: 0, refused: 0 };
  if (!res.ok) throw new Error(`listing shared skills: HTTP ${res.status}`);
  const list = (await res.json()) as Array<{ name: string; download_url: string; size: number }>;
  const seenFile = path.join(netSkillsDir(modelDir), "shared-seen.txt");
  mkdirSync(netSkillsDir(modelDir), { recursive: true });
  const seen = new Set(existsSync(seenFile) ? readFileSync(seenFile, "utf8").split("\n").filter(Boolean) : []);
  let installed = 0, refused = 0;
  for (const item of list) {
    if (!/^skill-[0-9a-f]{16}\.txt$/.test(item.name) || seen.has(item.name) || item.size > 64 * 1024 * 1024) continue;
    const r = await f(item.download_url);
    const result = r.ok ? installSharedSkill(model, modelDir, modelId, await r.text(), log) : { installed: false, why: `HTTP ${r.status}` };
    if (result.installed) installed++; else { refused++; log(`left out ${item.name}: ${result.why}`); }
    appendFileSync(seenFile, item.name + "\n");
    seen.add(item.name);
  }
  return { installed, refused };
}

/**
 * Share one skill: a pull request adding shared-skills/<model>/<file> to the
 * repo, made with the person's own GitHub token (from a fork of their own when
 * they do not own the repo). Returns the pull request's address.
 */
export async function shareSkill(skill: NetSkill, modelId: string, opts: { token: string; repo?: string; fetchImpl?: typeof fetch; log?: (s: string) => void }): Promise<string> {
  const f = opts.fetchImpl ?? fetch;
  const log = opts.log ?? (() => {});
  const repo = opts.repo ?? weightsRepo();
  const api = async (method: string, url: string, body?: unknown) => {
    const res = await f(url.startsWith("http") ? url : `https://api.github.com${url}`, {
      method, headers: { authorization: `Bearer ${opts.token}`, accept: "application/vnd.github+json", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${url}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.status === 204 ? {} : res.json();
  };
  const { name, text } = packSharedSkill(skill, modelId);
  const me = (await api("GET", "/user")).login as string;
  const upstream = await api("GET", `/repos/${repo}`);
  const owner = upstream.owner.login as string;
  let target = repo;
  if (me !== owner) {
    log(`making your own copy of ${repo} to send the skill from`);
    const fork = await api("POST", `/repos/${repo}/forks`, {});
    target = fork.full_name;
    for (let i = 0; i < 30; i++) { try { await api("GET", `/repos/${target}/git/ref/heads/${upstream.default_branch}`); break; } catch { await new Promise((r) => setTimeout(r, 2000)); } }
  }
  const base = await api("GET", `/repos/${target}/git/ref/heads/${upstream.default_branch}`);
  const branch = `shared-skill-${name.slice(6, 18)}`;
  await api("POST", `/repos/${target}/git/refs`, { ref: `refs/heads/${branch}`, sha: base.object.sha }).catch(() => undefined);
  await api("PUT", `/repos/${target}/contents/${SHARED_DIR}/${modelId}/${name}`, { message: `Shared skill for ${modelId}`, content: Buffer.from(text).toString("base64"), branch });
  const pr = await api("POST", `/repos/${repo}/pulls`, {
    title: `Shared skill for ${modelId} (${name.slice(6, 18)})`,
    head: me === owner ? branch : `${me}:${branch}`,
    base: upstream.default_branch,
    body: `A net skill learned on ${me}'s computer, shared as numbers only (no chat text).\n\nHeld-out score when it was made: ${skill.info.baseLoss.toFixed(3)} -> ${skill.info.skillLoss.toFixed(3)}. Every install checks it again before using it.`,
  });
  return pr.html_url as string;
}

/** Write the shared file next to the repo instead of sending it (no token). */
export function exportSharedSkill(skill: NetSkill, modelId: string, repoRoot: string): string {
  const { name, text } = packSharedSkill(skill, modelId);
  const dir = path.join(repoRoot, SHARED_DIR, modelId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, name), text);
  return path.join(dir, name);
}
