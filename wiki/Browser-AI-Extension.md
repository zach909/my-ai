# Browser AI Extension — Capabilities & Features

**Status:** Capability specification. This page describes the intended browser-agent experience; it does not claim that every capability is implemented or currently available.

## Purpose

Give NeuroClaw a persistent browser workspace so the agent can understand and operate websites with the user's permission. The extension should work with the browser sessions the user has already authenticated, while keeping actions visible, scoped, and approval-controlled.

## 1. Page Reading & Interaction

- Read visible webpage text and structured accessibility information.
- Inspect page screenshots when visual context is needed.
- Inspect page structure and interactive controls before acting.
- Click buttons, follow links, type text, and navigate between pages.
- Upload files and images when the user authorizes the upload.
- Fill forms and perform repetitive data-entry workflows.
- Work inside websites where the user is already signed in, such as Gmail, Google Docs, Notion, and Canva, without requiring a separate API connector for ordinary browser interaction.
- Respect website permissions, authentication boundaries, and the user's existing session. Never attempt to bypass login, CAPTCHA, paywall, or access controls.

## 2. Multi-Tab & Background Workflows

- Open, inspect, and operate multiple tabs in a dedicated AI tab group.
- Keep a multi-step task running while the user switches to other tabs.
- Maintain task state and report progress in the side panel.
- Notify the user when a decision, login, CAPTCHA, or approval is required.
- Pause at login screens and CAPTCHAs so the user can complete them manually; resume only after the user is ready.
- Provide a clear pause, resume, and stop control for every running workflow.

## 3. Data Extraction & Organization

- Extract user-authorized information from webpages, dashboards, and portals, including sites without an export button.
- Preserve source URLs and relevant context alongside extracted records.
- Convert collected information into organized notes, documents, spreadsheets, tables, or structured summaries.
- Let the user review the extracted data before it is saved, shared, submitted, or sent elsewhere.
- Avoid collecting unrelated page content or data outside the task's scope.

## 4. Shortcuts & Scheduled Tasks

- Save successful multi-step prompts and browser-action sequences as reusable slash-command shortcuts.
- Let users name, inspect, edit, run, and delete shortcuts.
- Support recurring schedules: daily, weekly, monthly, and annually.
- Show the schedule, next run, last run, and outcome for each recurring task.
- Require explicit setup and clear permissions before a task is allowed to run on a schedule.
- Pause scheduled tasks when credentials expire, a CAPTCHA appears, an approval is needed, or the workflow changes unexpectedly.

## 5. Developer & CLI Integration

- Connect the extension to approved local CLI coding tools, IDE extensions, and desktop workspace applications.
- Support bidirectional task handoff: the browser can provide context to local tools, and local tools can request browser inspection or actions.
- Inspect live DOM state and browser console errors for debugging.
- Monitor network requests for developer-authorized debugging and troubleshooting; redact credentials, cookies, authorization headers, and other secrets from logs and captured output.
- Change viewport dimensions to test responsive layouts.
- Compare live pages and builds against supplied design references or mocks.
- Record browser interactions as animated GIFs to document bugs, reproduction steps, and user flows.
- Keep local developer integrations disabled until the user explicitly connects and grants access.

## 6. Persistent Side Panel & Execution Modes

- Provide a persistent browser side panel as the main control surface.
- Allow model selection where more than one supported model is configured.
- Provide a fast execution mode for suitable low-risk tasks.
- Show the active task, current tab, recent actions, and pending approvals.
- Keep the user able to interrupt execution at any time.

## 7. Safety & Permission Controls

- Provide site-level access controls: users can allow, deny, or limit browser-agent access by site.
- Offer layered approval modes:
  - **Manual approval:** ask before each consequential action.
  - **Guarded automatic execution:** automatically perform only actions covered by explicit user-granted permissions and built-in safety checks; pause for anything outside those permissions.
- Treat sending messages, submitting forms, making purchases, deleting content, changing account settings, sharing files, and publishing content as consequential actions that require confirmation unless the user has explicitly configured a narrowly scoped automation for that exact class of action.
- Never expose passwords, session cookies, authentication tokens, or private browser storage to the model or to task logs.
- Do not bypass CAPTCHAs, authentication, security warnings, or website access restrictions.
- Keep an auditable action history with the site, action, time, result, and approval status, while excluding secrets.
- Provide immediate stop and revoke controls for site access, local integrations, and scheduled workflows.

## 8. Acceptance Criteria

The browser extension is ready for release only when tests demonstrate that:

1. It can read visible content and accessibility information from an authorized page.
2. It can perform user-approved navigation, clicking, typing, and file uploads.
3. It can manage a multi-tab task without losing task state when the user changes tabs.
4. It pauses for login, CAPTCHA, unexpected permissions, and required approvals.
5. It extracts only task-relevant data and preserves source references.
6. Shortcuts can be saved, edited, run, and deleted.
7. Scheduled workflows run only with explicit configuration and pause safely when blocked.
8. Local developer integrations require explicit connection and permission.
9. Debugging captures redact credentials and other secrets.
10. Site-level controls, action history, and immediate stop/revoke controls work.
11. Consequential actions cannot silently execute outside the user's configured approval policy.

## Related Pages

- [[Home|Wiki Home]]
- [[Chrome Apps|Chrome-Apps]]
- [[Plugins|Plugins]]
- [[System Access|System-Access]]
- [[Privacy & Security|Privacy]]
