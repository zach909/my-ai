/**
 * The on/off switch every small AI in the repo has as a net skill (ai-skills.ts is the list of them).
 *
 * A skill that is off is written on its own line in <data folder>/ai-skills/off.txt; no file means everything is on, as
 * before. The place that runs the AI asks aiSkillOn(name) first and does what it did before that AI existed when the
 * answer is no. Kept apart from the list so those places can import it without a circle.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dataRoot } from "../../interface/platform/app-paths.js";

export const aiSwitchFile = (): string => path.join(dataRoot(), "ai-skills", "off.txt");

export function aiSkillsOff(): string[] {
  const file = aiSwitchFile();
  if (!existsSync(file)) return [];
  try { return readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")); } catch { return []; }
}

export const aiSkillOn = (name: string): boolean => !aiSkillsOff().includes(name);

/** Writes the switch only; ai-skills.ts switchAiSkill checks that the skill exists and may be switched. */
export function writeAiSwitch(name: string, on: boolean): void {
  const off = new Set(aiSkillsOff());
  if (on) off.delete(name); else off.add(name);
  const file = aiSwitchFile();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, ["# AIs switched off, one name a line (ai-skills.ts).", ...[...off].sort()].join("\n") + "\n");
}
