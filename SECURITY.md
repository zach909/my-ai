# Security Policy

## Supported versions

NeuroClaw / my-ai is experimental. Security fixes are made against the current development branch; older releases may not receive backports.

| Version | Security support |
|---|---|
| Current default branch (main) | Best-effort security fixes |
| Older commits, tags, and forks | Not guaranteed |

Use the latest available version where possible. Fork maintainers are responsible for applying relevant fixes.

## Reporting a vulnerability

**Do not report an undisclosed vulnerability in a public issue, discussion, pull request, or chat.**

Use GitHub's private vulnerability reporting feature for this repository if enabled: open the repository's **Security** tab and choose **Report a vulnerability**. This creates a private report visible to maintainers.

If private vulnerability reporting is unavailable, contact the repository owner, [@zach909](https://github.com/zach909), through GitHub and ask for a private channel. Do not include exploit details or sensitive data in a public message.

Include, where possible: affected version/commit and environment; the affected component; clear reproduction steps and impact; a proof of concept with secrets and personal data removed; and whether exploitation is known to be active.

Do not access, alter, or download other people's data, disrupt services, or test beyond what is necessary to demonstrate the issue. Stop if you encounter real user data.

## Response goals

The maintainer aims to acknowledge a private report within **five business days** and provide an initial assessment or status update within **ten business days**. These are goals, not guaranteed service levels. Investigation time depends on severity, reproducibility, and maintainer availability.

If accepted, the maintainer will work on a fix, assess affected versions, and coordinate a release or mitigation. If declined, the maintainer will explain why when possible. Please allow reasonable time for investigation and coordinated disclosure before publishing technical details.

## Scope

Report issues affecting confidentiality, integrity, or availability, including unsafe command execution, unauthorized file access, authentication or authorization bypass, data exposure, insecure network listeners, and dependency or update-chain compromise.

Use the normal issue tracker for general bugs, feature requests, and support questions. Vulnerabilities in unrelated third-party services should be reported to their maintainers.

## Safe harbor

Good-faith research following this policy is appreciated. This policy is not blanket authorization to test systems you do not own or administer. Do not violate applicable law, access data without authorization, or cause harm. If a test unexpectedly exposes data or affects availability, stop and report it privately.
