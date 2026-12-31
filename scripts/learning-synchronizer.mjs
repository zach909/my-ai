#!/usr/bin/env node
/**
 * learning-synchronizer.mjs — Publish trained net-skills to GitHub.
 *
 * After domain net-skills are trained locally, this publishes them to
 * the `beta` branch (never main) under extension-builder/net-skills/. The trained neurons
 * (not the conversation text) are committed to git so other instances
 * can pull them and improve further.
 *
 * Absolute privacy: conversation text never leaves the machine. Only
 * the trained neural weights are published.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishFilesToBranch, isProtectedBranch, autonomousPushEnabled } from './git-worktree-utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const NET_SKILLS_DIR = path.join(ROOT, 'extension-builder', 'net-skills');

/** Same variable and default as skill-agent.mjs and skill-drill-agent.mjs: `beta`, never main/master. */
export const TARGET_BRANCH = process.env.NEUROCLAW_SELF_IMPROVE_BRANCH || 'beta';

/**
 * Publish trained net-skills to TARGET_BRANCH, from a throwaway worktree: the checkout this runs in is never
 * switched to another branch or committed to. main/master are refused, and NEUROCLAW_SELF_IMPROVE_PUSH=0 publishes
 * nothing. `publish` is replaceable for tests.
 */
export async function publishNetSkills(skillFiles, publish = publishFilesToBranch) {
  if (!skillFiles || skillFiles.length === 0) {
    console.log('[learning-sync] No skill files to publish.');
    return { ok: true, published: 0, reason: 'no-skills' };
  }
  if (!autonomousPushEnabled()) {
    console.log('[learning-sync] Pushing is off (NEUROCLAW_SELF_IMPROVE_PUSH=0): skills kept on this machine only.');
    return { ok: true, published: 0, reason: 'push-off' };
  }
  if (isProtectedBranch(TARGET_BRANCH)) {
    console.log(`[learning-sync] refusing to push to ${TARGET_BRANCH}: autonomous agents never push to main/master.`);
    return { ok: false, refused: true, error: `protected branch ${TARGET_BRANCH}` };
  }

  const files = [];
  for (const skillFile of skillFiles) {
    if (!existsSync(skillFile)) {
      console.warn(`[learning-sync] Skill file not found: ${skillFile}`);
      continue;
    }
    files.push({ relPath: `extension-builder/net-skills/${path.basename(skillFile)}`, content: readFileSync(skillFile, 'utf8') });
  }
  if (files.length === 0) return { ok: true, published: 0, reason: 'no-files' };

  const result = publish(
    files,
    `Update net-skills with conversation learnings\n\n` +
      `Published ${files.length} trained domain net-skill(s). ` +
      `Conversation content remains local and private. ` +
      `Only trained neural weights are shared.\n\n` +
      `Co-Authored-By: NeuroClaw Learning System <learning@neuroclaw.local>`,
    TARGET_BRANCH,
  );
  if (!result.ok) {
    console.error(`[learning-sync] Push to ${TARGET_BRANCH} failed:`, result.error);
    return { ok: false, error: result.error };
  }
  if (result.noop) {
    console.log('[learning-sync] No files changed, nothing to publish.');
    return { ok: true, published: 0, reason: 'no-changes' };
  }
  console.log(`[learning-sync] Published ${files.length} net-skill(s) to ${TARGET_BRANCH}.`);
  return { ok: true, published: files.length };
}

/**
 * Retrieve all published net-skills from the repository.
 */
export function getPublishedNetSkills() {
  if (!existsSync(NET_SKILLS_DIR)) {
    return {};
  }

  const skills = {};
  const files = readdirSync(NET_SKILLS_DIR).filter(f => f.endsWith('.net-skill.json'));

  for (const file of files) {
    const filePath = path.join(NET_SKILLS_DIR, file);
    try {
      const data = JSON.parse(readFileSync(filePath, 'utf8'));
      const domain = data.domain || file.replace('.net-skill.json', '');
      skills[domain] = { ...data, filePath };
    } catch (err) {
      console.warn(`[learning-sync] Failed to parse ${file}:`, err.message);
    }
  }

  return skills;
}

/**
 * Check if any local skills differ from published versions.
 */
export function hasUnpublishedChanges(localSkills, publishedSkills) {
  for (const [domain, localSkill] of Object.entries(localSkills)) {
    const publishedSkill = publishedSkills[domain];

    if (!publishedSkill) {
      // New skill not yet published
      return true;
    }

    // Compare version numbers and training sample count
    if (
      (localSkill.version ?? 0) > (publishedSkill.version ?? 0) ||
      (localSkill.trainingSamples ?? 0) !== (publishedSkill.trainingSamples ?? 0)
    ) {
      return true;
    }
  }

  return false;
}

export default {
  publishNetSkills,
  getPublishedNetSkills,
  hasUnpublishedChanges,
};
