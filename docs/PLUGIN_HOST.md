# Plugin host

`plugin_manager/host.ts` is the one small thing that is not a plugin. Everything else is meant to be a
`KernelPlugin`: a named unit with a lifecycle, the plugins it needs, the services it offers and the HTTP routes it
owns. The host starts them in dependency order, stops them in reverse, passes services between them, hands the server
the routes of the plugins that are running, and remembers which are turned off.

This is separate from `PluginRegistry` (`plugin_manager/registry.ts`), which runs the agent's chat-command plugins
(location, camera, file system and so on). That registry is unchanged.

## Everything is a plugin

The whole app is made of these (owner's rule, 2026-12-22, `AGENTS.md`):

| What | Where | How many | Turned off with |
| --- | --- | --- | --- |
| Route groups: accounts, safety, agent, weights, commons and so on | `interface/server-plugins.ts` | 15 | `POST /api/plugin-host/<id>/disable` |
| Every other address and page | `interface/route-plugins/`, one file each | about 70 | the same |
| What the server does when it starts | `interface/boot-plugins.ts` (`phase: "boot"`) | 23 | the same, from the next start |
| Every part of the AI: brain, memory, planner, hive, critic, curiosity | `src/system-parts.ts` | 54 | `NEUROCLAW_PARTS_OFF=id,id` |
| Every step of answering a message | `interface/runner-plugins.ts`, `llm.js` ([LOOP_PLUGINS.md](LOOP_PLUGINS.md)) | 23 | `POST /api/loop-plugins` |
| The tools the AI uses | `plugins/` | one a file | `PluginRegistry` |
| Terminal commands and start modes | `interface/cli.ts`, `interface/main.ts` | one each | replaced through the hub |
| Plugins the AI makes itself | made while it runs ([AI_PLUGINS.md](AI_PLUGINS.md)) | any | `POST /api/self-learn` |

`interface/web-server.ts` only listens, checks who is asking, and hands the request to the first route plugin that takes
it. Between the route plugins each path belongs to one.

`plugin_manager/catalogue.js` puts every file of the repository in exactly one plugin, and `node scripts/check-plugins.mjs`
fails when a file has none, or when something is wired in by hand. `GET /api/plugin-host` lists all of it.

### What cannot be switched off while the app runs

A plugin in the catalogue without an `off` line is a set of files that the others import directly: the maths, the zip
archive, the danger protocol, the docs, the build scripts. It has an owner and a boundary, but no switch: turning off the
module every other one is built on would only be a crash. Its behaviour is changed by replacing the part or step that uses
it.

A system part marked `required` is used by another part. It can be replaced (`replaceSystemPart`), not turned off.
A boot plugin marked `critical` stops the server from starting when it fails, as the code it came from did.

## Guarded plugins

A plugin marked `guarded` can be turned off only by the owner (`actor: "owner"`). A request from the agent acting on its
own, or from the system, is refused before anything is stopped, and so is turning off a plugin that a guarded one
depends on. Without this, anything the agent can call could switch off what watches the agent, which the danger protocol
already treats as the worst thing it can do.

## Turning plugins off and on

- `GET /api/plugin-host` lists every plugin: state, whether it is on, what it needs and offers, any error.
- `POST /api/plugin-host/<id>/disable` and `/enable` (owner or admin only). Turning one off stops everything that needs
  it; turning it back on restarts what was stopped only for that reason.
- The choice is kept in `plugins.json` beside the other config files (`interface/platform/app-paths.ts`).
- A plugin that is turned off answers nothing, and the paths it kept open past the password gate close with it.
- `plugin-host-routes` cannot be turned off over HTTP: it is how plugins are turned back on.
