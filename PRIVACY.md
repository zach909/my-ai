# Privacy Policy

**Effective date: December 20, 2026**

This policy describes the privacy behavior intended and documented for NeuroClaw / my-ai. It is a plain-language project notice, not legal advice or a guarantee that every build and configuration behaves identically. Review the code and settings for the version you run. If you operate the software for others, you are responsible for providing required notices and obtaining required consent.

## 1. Local-first design

The software is designed to run on the user's own computer. Core local operation does not require sending conversation content to project maintainers. The project does not describe a central account service, advertising tracker, or routine analytics service as part of its core local operation.

Optional features, integrations, and user configuration can send information to other systems. Do not assume all network activity is disabled because the application runs locally.

## 2. Information processed locally

Depending on features used, the application may process or store prompts, conversation messages and responses; local memory, notes, model state, learned weights and training records; files or folders selected for search or processing; settings and diagnostic information; screenshots or microphone audio if capture is enabled; and credentials or tokens used to connect services.

Data may be stored in the application directory or user data directories. Paths and retention vary by platform and release. People with access to your account, device, backups, or unencrypted files may be able to access it.

## 3. When information may leave your device

| Feature | Information that may be sent | Destination and trigger |
|---|---|---|
| Web search | Search query text | The search provider or SearXNG instance you configure, when a search is invoked. A local instance keeps the request on your machine or network; a remote instance does not. |
| Hosted mode | Guest prompts or job text and service records needed to manage hosted jobs | The host computer you choose. The host processes guest requests and may be able to read their contents. |
| Compute sharing | A prompt or job sent for remote processing and authorization data | The remote computer you choose or a computer to which you issue a lease. The processing computer can read the job. |
| Peer synchronization | Improvement or synchronization payloads | Peers you configure. Verify the payload and peer identity before enabling. |
| Self-improvement or repository publishing | Model/training metadata and changes the feature is configured to publish | The configured repository and branch, if publishing is enabled. Inspect the current implementation and settings. |
| Shared learning | Model-weight or learning-update data | The configured repository or synchronization destination, if enabled. Such data may be derived from local use even when it is not readable conversation text. |
| Screen or microphone capture | Captured material | Check the specific feature and version to determine storage and any transmission. Do not assume capture is always local without verifying its implementation. |

This table lists documented examples, not an exhaustive guarantee for every build. Plugins, extensions, integrations, and future features may introduce additional destinations and data flows. A local server exposed to a network can receive information from other devices.

## 4. Sharing and consent

Enable capture, hosting, peer, or compute-sharing features only when you understand who can access the information. Obtain consent before recording or processing other people's conversations, voices, images, screens, or personal information where required. Do not send secrets, credentials, confidential business data, or personal information to a remote service unless authorized and assessed.

## 5. Security and retention

The project includes encryption-related code, but encryption is not necessarily enabled for every data store or installation. The presence of encryption utilities is not a guarantee that all data is encrypted at rest or end-to-end encrypted. Protect your device account, backups, credentials, and passphrases.

Retention depends on the feature and configuration. Deleting the application may not delete backups, exports, logs, or data stored by external services. Deletion from a remote destination may require action by the service or computer that received the information.

**Password detector.** What looks like a password, PIN, one-time code or key is replaced with "[password hidden]" before the AI reads a message, an attached file, a tool result or the words on a shared screen, and before the message is saved. It runs on your computer, by rules, and can miss some. What you type yourself is also saved in your encrypted password keeper on this computer, unless you turn that off. It does not change files or chats saved before. See `docs/PASSWORD_DETECTOR.md`.

## 6. Children's information

The project is not represented as a service designed for children. Operators who make it available to children must assess and meet applicable age, consent, and privacy requirements.

## 7. Changes and contact

This policy may change when the software or its integrations change. If you find a mismatch between this policy and the code, report it through [GitHub](https://github.com/zach909/my-ai). Do not post private data, credentials, or security vulnerabilities publicly.
