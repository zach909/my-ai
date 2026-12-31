# Contributing to NeuroClaw

Thanks for your interest in contributing! NeuroClaw is a local-first AI agent
powered by the OneBrain neural mesh engine — an educational project in beta, and
contributions of all kinds help.

This guide covers the basics. For deeper background, see
[README.md](README.md), [STRUCTURE.md](STRUCTURE.md), the docs in
[docs/](docs/), and [AGENTS.md](AGENTS.md) (instructions that also apply if an
AI assistant is helping you).

## Before you start

1. **Read the ground rules.** This project has a strict **no-third-party-runtime-
   dependency** policy: the shipped code must not pull in third-party runtime
   libraries. `node --run check:third-party` enforces it, and changes to
   `.third-party-allowlist.json` are owner-only (see `.github/CODEOWNERS`). If
   your idea seems to need a new dependency, open an issue to discuss it first.
2. **Respect the code of conduct.** We expect everyone to follow
   [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
3. **License.** Contributions are licensed under
   [Apache License 2.0](LICENSE), the same license as the project. By submitting
   a pull request you confirm you have the right to contribute the code under
   that license.

## How to contribute

### Report a bug

Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md). Include:
what you expected, what happened, the exact commands you ran, your OS and
version, and relevant log output. Reproduction steps matter more than
descriptions.

### Suggest a feature or idea

Open a [feature request](.github/ISSUE_TEMPLATE/feature_request.md) or check
[Ideas.md](Ideas.md) first — many ideas are already tracked there with scores.
If your idea overlaps, comment on the existing one instead of opening a duplicate.

### Fix something yourself

1. Fork the repository and create a branch off `main` named for the change
   (e.g., `fix/chat-scroll`, `feat/skill-loader`).
2. Set up the project:
   ```bash
   node --run setup      # dev tooling only (TypeScript, vitest) and the AI, Kimi — no runtime deps, no npm
   ```
3. Make your change. Keep commits focused; write messages that explain *why*,
   not just *what*.
4. Verify before pushing:
   ```bash
   node --run lint       # third-party check + no-browser check + type check
   node --run test       # smoke, platform, training, model-change, integration, installer tests
   ```
5. Open a pull request against `main`. Fill in the template, link any related
   issues (`Fixes #123`), and describe how you tested user-facing changes.
6. Accessibility matters: for UI changes, follow the guardrails in
   [ACCESSIBILITY.md](ACCESSIBILITY.md) and mention what you checked.

A maintainer will review your PR. Expect feedback — it's about the code, not
about you. Small, reviewable PRs merge faster than big ones.

## Development notes

- **Node ≥ 20**, ES modules throughout (`"type": "module"`). Python is used for
  training (`requirements.txt`) and lives under `training/` and `tests/`.
- The dev server is `node --run dev`; the app entry points are listed in
  `package.json` scripts (`app`, `chat`, `workbench`, `server`, …).
- Git hooks are installed by `node --run prepare` (from `.githooks/`); they run the
  third-party guard automatically. Don't disable them to get a commit through —
  fix the cause or open an issue.
- Generated artifacts (`generated/`, `dist/`) should not be committed by hand.
- If you're unsure where a change belongs, [STRUCTURE.md](STRUCTURE.md) and
  `docs/FILE_GUIDE.md` map every directory.

## AI-assisted contributions

AI tools are welcome helpers, but **you are responsible for what you submit**:
read every line, understand it, and be able to defend it in review. Disclose
significant AI assistance in the PR description, and make sure generated code
complies with the no-third-party-dependency rule and the Apache 2.0 attribution
requirements.

## Getting help

- Open a [general issue](.github/ISSUE_TEMPLATE/custom.md) with the `question`
  label, or ask on the project's discussions/issues.
- Security issues: see [docs/SECURITY.md](docs/SECURITY.md) and report privately
  rather than filing a public issue.

By contributing, you agree that your contributions will be licensed under the
[Apache License 2.0](LICENSE).
