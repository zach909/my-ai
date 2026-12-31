# Accessibility

NeuroClaw is a local-first AI agent that runs on your own computer — no account,
no cloud. Software like this should be usable by everyone, including people who
use keyboards, screen readers, magnification, or other assistive technology.
This document describes our accessibility commitments, what we expect from
contributors, and how to report a barrier you run into.

We write for people who may be reading this after something didn't work for
them. If anything here doesn't match your experience, please tell us — that's a
bug, not user error.

## Priorities

Our target is **WCAG 2.1 Level AA** as an aspirational goal across the app's
main surfaces. This is a target, not a verified conformance claim: we have not
completed a formal evaluation with an external auditor, so we don't state
conformance anywhere else.

In rough priority order:

1. **Keyboard access** — the terminal UI (`node --run chat`, `node --run workbench`)
   and the desktop app must be fully operable without a mouse, with a visible
   focus indicator.
2. **Screen reader support** — labels, roles, and reading order for the web UI
   and extension pages; sensible plain-text output for terminal surfaces.
3. **Readable content** — text scaling up to 200% without loss of function,
   sufficient color contrast, and captions/transcripts where media appears.
4. **Respect system preferences** — honor reduced-motion and forced-colors /
   high-contrast settings in the browser-based UIs.
5. **Plain language** — documentation and in-app messages written at a level
   someone under stress or using a translation tool can follow.

## Contributor expectations

Accessibility guardrails that apply to contributions:

- **Don't break keyboard flow.** Any new interactive control must be reachable
  and operable by keyboard alone, and must not trap focus.
- **Use semantic markup first.** Prefer real buttons, links, headings, and
  landmarks over `div`s with click handlers. If you add ARIA, it must replace a
  missing semantic, not decorate an existing one.
- **Contrast and motion.** New colors used for text or meaningful states need a
  4.5:1 contrast ratio (3:1 for large text); animations need a
  `prefers-reduced-motion` fallback. Stylelint runs on styles
  (`.stylelintrc.json`); extend it rather than bypassing it.
- **Evidence with user-facing changes.** In the pull request, briefly describe
  what you checked and how — e.g., "tabbed through the dialog in Firefox +
  NVDA" or "verified 200% zoom in Chrome." A short recording is welcome but not
  required.
- **Tests and checks still pass.** `node --run lint` and `node --run test` must pass;
  if a change touches UI structure, add or update a smoke test where practical.

Name specific assistive tools in your report only when you actually used them —
we'd rather have honest partial evidence than a checklist nobody ran.

## Reporting accessibility issues

Report a barrier through the normal issue tracker:
[github.com/zach909/my-ai/issues](https://github.com/zach909/my-ai/issues).
You do not need to disclose that you have a disability, and you don't need
special vocabulary — describe what you were trying to do and what got in the
way. Screenshots or recordings are helpful but optional.

Useful context, if you can share it:

- The task you were attempting (e.g., "start a chat session")
- Where it happened (app surface, page or URL, command)
- What you observed vs. expected
- Your operating system and version
- Browser and version, if relevant
- Assistive technology in use (screen reader, switch control, magnifier, etc.)

### Severity

Maintainers assign or confirm severity during triage; reporters don't need to
pick one.

- **Blocker** — a core task is impossible with assistive tech or keyboard only
  (e.g., the send button can't be reached by Tab).
- **Major** — a core task is possible but painfully difficult or slow (e.g.,
  unlabeled controls force guesswork through a whole form).
- **Moderate** — friction in a secondary area, or a workaround exists but isn't
  discoverable (e.g., low contrast on a rarely-used settings label).
- **Minor** — polish issues with limited impact (e.g., slightly off heading
  order on a documentation page).

### How we respond

- We aim to acknowledge every accessibility issue within **one week**.
- Blockers and Major issues are triaged first and we post a status update at
  least weekly while open, including any temporary workaround we know about.
- When a fix ships, we ask the reporter to verify it when they're willing and
  able to — verification is never a condition of keeping the issue open.
- If we decide not to fix something, we say so plainly with the reason, and
  document any equivalent-access alternative.

## Ownership and maintenance

The project owner (**@zach909**, see `.github/CODEOWNERS`) is responsible for
accessibility: triaging accessibility-labeled issues, keeping this statement
accurate, and reviewing changes to the guardrails above. This statement is
reviewed at least twice a year, and whenever a major UI surface ships or
changes. If ownership ever transfers, updating this section is part of the
handoff.

## Supported environments

These are the surfaces NeuroClaw ships and the environments we aim to keep
usable:

- **Desktop app / web UI** — latest two versions of Chrome/Edge and Firefox on
  Windows, macOS (Apple silicon), and Linux (x64). Screen reader spot-checks
  with NVDA (Windows) and VoiceOver (macOS).
- **Terminal UI** (`chat`, `workbench`) — any terminal emulator that supports
  standard escape sequences; plain-text output is designed to read sensibly to
  Orca, NVDA, and VoiceOver in terminal mode.
- **Browser extension** — follows the browser-support list above, since it
  inherits the browser's accessibility features.
- **Android app** — basic TalkBack operation of the main chat screen; deeper
  mobile testing is ongoing (see Known limitations).
- **Input methods** — keyboard, mouse, touch, and OS-level alternatives
  (sticky keys, magnifier, OS text scaling).

Combinations not listed here haven't been evaluated; we avoid claiming support
for them.

## Known limitations

Honest snapshot of barriers we're aware of as of December 2026:

- **Terminal UI is power-user oriented.** It's keyboard-operable, but some
  dense panels read poorly to screen readers in long transcripts. Workaround:
  use the web/desktop UI or export conversations to plain text.
- **Some generated/legacy pages lack full landmarks.** A few docs and wiki
  pages render headings without proper structure; screen-reader navigation by
  heading can be inconsistent there.
- **Media in docs has no captions yet.** Animated diagrams
  (`make-wiki-animations` output) currently ship without captions or text
  alternatives; descriptions live in surrounding prose where available.
- **Android TalkBack coverage is partial.** Chat works; settings screens are
  less consistent.

If you hit a barrier not listed here, please file an issue — undocumented
barriers are exactly what this section should grow to include.

## Feedback and improvements

Suggestions about this statement or our accessibility practices are welcome as
issues or discussions on the repository. For an active barrier you're hitting
right now, use the reporting process above so it gets triaged as a bug rather
than lost in feedback.
