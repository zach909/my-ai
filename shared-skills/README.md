# Shared skills

What Kimi learned on people's own computers, shared as numbers only.

Each file here is one net skill (`shared-learning.ts`): a small added-on
network and its on/off gate, made on one model (`shared-skills/<model>/`).
No chat text is in these files. Every install checks a skill again before
using it: plain text must not score worse with it switched on.

Share one of yours with `node scripts/open-model.mjs share <skill name>`
(it opens a pull request with your own GitHub token). The check
`.github/workflows/shared-skills.yml` refuses any file that is not exactly a
skill. Receiving is on by default (`NEUROCLAW_SHARED_SKILLS=off` stops it);
sharing is never automatic unless you set `NEUROCLAW_SHARE_LEARNING=on`.
