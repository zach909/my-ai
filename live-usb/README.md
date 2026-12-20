# NeuroClaw Live USB

A bootable USB image: plug it into any PC, boot from it, and NeuroClaw
starts automatically in a fullscreen kiosk window -- no installation, no
setup. An "Install NeuroClaw" button inside the app itself (visible only
when running from this live image) launches a graphical installer to put
it permanently on the machine's own disk, with the option to fully encrypt
that install (LUKS -- the Linux equivalent of BitLocker).

This directory is a [Debian live-build](https://live-team.pages.debian.net/live-manual/)
configuration tree, not a pre-built image. Building the actual `.iso` has
to happen on a real Linux machine with root -- **it cannot be built or
boot-tested from the sandboxed session that generated these files**, which
has no `live-build`/`debootstrap`/loop-device access and no real hardware
to boot on. Everything below is written to be run by you.

## What you get

- **Boot it, and it just runs.** The live session auto-logs in, starts an
  X session running nothing but NeuroClaw's own window, full screen
  (`scripts/desktop-launcher.mjs --fullscreen`; no browser). No desktop, no taskbar,
  no login prompt to get past.
- **"Install NeuroClaw" from inside the app.** A button appears in the
  sidebar (bottom, only when running from this live image) that launches
  [Calamares](https://calamares.io/), a graphical installer used by a wide
  range of Linux distros (Manjaro, EndeavourOS, KDE neon, MX Linux, and
  Parrot OS among them -- see `store/wiki/ParrotOSTools.md` in this repo
  for the one already documented here). Its normal "erase disk and
  install" flow includes an **"Encrypt system"** checkbox (LUKS) once
  `cryptsetup` is present, which this image installs specifically so that
  checkbox is there.
- **A prebuilt baseline that just runs.** The backend (`dist/`) and the
  window program are built once, when the image is made. Booting runs them as
  they are: no update check, no `tsc`, no build tools in the image at all.
- **The AI is never root.** NeuroClaw runs as the live session's own user
  (`user`). Root-only work goes through an **approved list** of administrator
  commands that run with no password prompt -- and only that list (see
  "Administrator commands" below).
- Nothing here modifies the machine you boot it on unless you explicitly
  click Install and complete Calamares' own confirmation steps -- a plain
  boot-and-try is exactly as non-destructive as booting any other live
  Linux USB.

## Prerequisites (on the machine that builds the ISO)

- A real Debian- or Ubuntu-based machine or VM, **with root** (`live-build`
  itself needs it for the chroot/mount work `lb build` does).
- `sudo apt-get install live-build rsync`
- **~20GB+ of free disk** during the build (a full Debian base system, this
  repo's `node_modules` with its build tools and `rustc` while the hook builds
  -- both removed again before the squashfs is made -- the assembled
  squashfs, and the final ISO all exist at once mid-build). The finished ISO itself will
  likely land somewhere in the 3-6GB range.
- A working internet connection (the build fetches a base Debian system
  and every package in `config/package-lists/neuroclaw.list.chroot` from a
  real Debian mirror).
- 20-60+ minutes, depending on your connection and disk speed. This is a
  real OS build, not a quick script.

## Building it

```sh
cd live-usb
sudo ./build.sh
```

This stages a pruned copy of the repo, runs `lb config`, then `lb build`.
When it finishes, look for `live-image-amd64.hybrid.iso` in this
directory.

The build hook (`config/hooks/live/0100-neuroclaw-setup.hook.chroot`)
**stops the image build** if `dist/interface/main.js` or
`native/target/neuroclaw-window` did not come out of it, or if the sudoers
allowlist could not be written and checked -- a broken baseline fails here,
on the build machine, not as a black screen at boot.

## Writing it to a USB drive

**Find the right device first -- this step overwrites the ENTIRE drive you
point it at, with no per-partition prompt and no confirmation beyond what
you type yourself.**

```sh
lsblk                     # find your USB drive's device name, e.g. sdb -- NOT sdb1
sudo dd if=live-image-amd64.hybrid.iso of=/dev/sdX bs=4M status=progress conv=fsync
```

Replace `/dev/sdX` with your actual USB device (whole-disk, not a
partition -- `/dev/sdb`, not `/dev/sdb1`). Double- and triple-check this
against `lsblk`'s output before running it. `dd` does not ask "are you
sure" -- pointing it at the wrong device silently destroys whatever was on
it. On macOS, the device path looks like `/dev/rdiskN`; on Windows, use
[Rufus](https://rufus.ie/) or [balenaEtcher](https://www.balena.io/etcher/)
instead of `dd`.

## Boot-testing it

Boot the target machine from the USB (its BIOS/UEFI boot menu -- usually
F12, F10, Esc, or Del at power-on, varies by manufacturer) and confirm:

1. It reaches a fullscreen NeuroClaw window on its own, with no login
   prompt or desktop visible first -- within seconds, since nothing is
   compiled at boot.
2. The chat actually works (talking to it exercises the real backend, not
   just the frontend shell).
3. The "Install NeuroClaw" button appears in the sidebar and launches
   Calamares (through `sudo -n`, with no password -- it is on the approved
   list).
4. On a second console (Ctrl+Alt+F2, log in as `user` / password `live`):
   `ps -o user= -C node` shows `user`, not `root`; `sudo -n -l` lists only
   the approved lines; `sudo -n apt-get update` works with no prompt; and
   `sudo -n id` is refused.
5. In Calamares' partition step, choosing "erase disk" shows an "Encrypt
   system" option -- **don't actually run a full install through to disk
   on a machine you care about unless you mean to.** Test the flow on a
   spare machine or a disposable VM.

None of this was boot-tested by the session that wrote these files -- it
could not be. Please report back (or just fix it directly) if something
here doesn't come up the way this document says it should; the most
likely failure points are noted below.

## Why :7861, and why boot does no build

The backend serves the whole app itself, on :7861 -- the home chat at `/`,
Settings at `/settings`, and the API under `/api` -- using Node built-ins
only. There is no separate frontend server. `neuroclaw.service` starts it
straight from the prebuilt `dist/` (`node /opt/neuroclaw/dist/interface/main.js
web 7861`, the same thing `npm start` / `scripts/start.mjs` runs), and
NeuroClaw's own window (`native/target/neuroclaw-window`, also built in the
hook) attaches to it full screen.

Earlier versions ran `npm run dev` at boot, which checked for updates and
rebuilt the whole backend with `tsc` every time -- on a live session that
cannot keep anything between boots, that was the same compile on every boot,
and it kept the whole TypeScript toolchain in the image. `npm run dev` is
unchanged for people working on the code; the image just no longer uses it.

Since nothing in the image compiles anything, the hook removes the build
tools after building: `npm prune --omit=dev` (package.json has no runtime
dependencies -- the backend uses Node built-ins only, and nothing it loads
imports `typescript`; the workbench's optional type check simply reports
nothing without it) and `apt-get purge rustc`. No lockfile is committed, so
the hook installs the tools with `npm install --ignore-scripts
--legacy-peer-deps` (the same command CI runs) and not `npm ci`.

## Administrator commands (no password, approved list only)

NeuroClaw runs as `user` (the live session's user; live-config creates it at
boot with uid 1000), never as root. Some things need root -- installing a
package, restarting networking, running the installer. Those go through
Settings > Access > Administrator commands, and on this image they run with
**no password prompt**, but only for an approved list:

| Allowed (no password) | What it allows |
| --- | --- |
| `/usr/bin/apt-get update` | Refresh package lists. |
| `/usr/bin/apt-get install -y *` | Install packages by **name** from the configured Debian sources. Only plain names may follow: nothing starting with `-` (so no `-o ...` tricks that run commands) and nothing with a `/` (no local `.deb` files or paths). |
| `/usr/bin/systemctl restart NetworkManager` | Restart networking. |
| `/usr/bin/calamares` | Start the installer (no arguments). The "Install NeuroClaw" button uses this. |

How it fits together:

- The list lives in `config/includes.chroot/etc/skel/.neuroclaw/config/linux-privilege-broker.json`
  (copied into the live user's home at boot), with `"passwordless": true`.
- At image build time the hook runs `scripts/sync-sudoers.mjs`, which turns
  exactly those lines into `/etc/sudoers.d/neuroclaw` (one `NOPASSWD` rule
  each, for `user` only), checks it with `visudo -cf`, and installs it root-owned,
  mode 0440. A bare program becomes `program ""` (no arguments at all); a
  trailing ` *` becomes a sudo regular expression allowing plain operands only.
  Shells, interpreters, editors and other programs that can start a root shell
  are never written into sudoers, whatever the list says.
- The app runs those lines with `sudo -n --` (no prompt). Anything not on the
  list is refused before sudo is even called, and every request -- run or
  refused -- is written to the audit log (`~/.neuroclaw/config/sudo-audit.log`,
  also shown under "Recent requests" in Settings).
- **sudoers is the real boundary.** The settings file is the user's own, so
  the AI could edit it -- but that changes nothing: sudo only lets through what
  is in the root-owned `/etc/sudoers.d/neuroclaw`, which only changes when the
  image is rebuilt (or, on an installed system, when an administrator runs
  `sudo node scripts/sync-sudoers.mjs`). Same for a direct `sudo` call from a
  terminal tool: it gets the same four lines and nothing else.
- **live-config's blanket sudo is turned off.** By default live-config gives
  the live user `user ALL=(ALL) NOPASSWD: ALL` (`/etc/sudoers.d/live`) and a
  polkit rule approving every action without a prompt. With either in place
  the AI would effectively be root and the list above would mean nothing.
  `build.sh` therefore boots the image with live-config's `noroot` option
  (`--bootappend-live "boot=live components quiet splash noroot"`), which
  skips both and keeps `user` out of the `sudo` group. To debug as root for
  one boot, edit the boot entry and delete `noroot`.
- Commands added in Settings later in a live session are allowed in the
  list but are **not** in sudoers, so they fail with a message saying so
  (nothing runs) -- there is no root password on the live image to approve
  them with. Change the list in the JSON file above and rebuild the image.
- To change the list: edit that JSON file (absolute paths; end a line with
  ` *` only for plain extra operands), rebuild. Check a line against
  [GTFOBins](https://gtfobins.github.io/) first: any program that can run
  other programs, edit files or open a shell is root for whoever runs it.

On a normal (non-live) install, passwordless is **off** by default and every
administrator command asks for the password through the OS (pkexec, or sudo
with an askpass program), as before. Turning it on there is the switch in
Settings > Access, followed once by `sudo node scripts/sync-sudoers.mjs`.

## Known limits / things to check if something's off

- **Node.js version.** Debian stable's own `nodejs` package can lag behind
  what this project expects. If `config/hooks/live/
  0100-neuroclaw-setup.hook.chroot`'s `npm install` fails during the build,
  check `node -v` inside the chroot and consider swapping the `nodejs`/
  `npm` entries in `config/package-lists/neuroclaw.list.chroot` for the
  [NodeSource](https://github.com/nodesource/distributions) repository
  instead, added as an extra `lb config` apt source.
- **Image build stops in the hook.** That is on purpose when the backend
  or window program did not build, or `/etc/sudoers.d/neuroclaw` could not be
  written and checked: the hook's last `[neuroclaw-setup] FAILED:` line says
  which.
- **sudo regular expressions** (the `apt-get install -y *` line) need sudo
  1.9.10 or newer -- Debian 12 has 1.9.13 and Debian 13 has 1.9.16. On an
  older base, `visudo` rejects the file and the build stops rather than
  installing a broader rule.
- **The installer and the live user's display.** The service sets
  `DISPLAY=:0` and `XAUTHORITY=/home/user/.Xauthority` (where `startx` puts
  it) so Calamares, started with `sudo -n`, opens on the kiosk screen. If the
  button does nothing, check `journalctl -u neuroclaw` and that file.
- **Persistence.** This is a plain (non-persistent) live image: chats,
  settings, and anything else written during a session are gone on
  reboot, same as any live Linux USB without a persistence partition set
  up. Adding one is a real, well-documented live-build feature
  (`--union` overlay + a `persistence.conf` on the USB's own free space)
  but is out of scope here -- ask if you want it added.
- **WiFi drivers.** `network-manager` is installed, but some WiFi chipsets
  need proprietary firmware packages (`firmware-iwlwifi`, etc., from
  `non-free-firmware`) that aren't listed here since the specific chipset
  varies by machine. `lb config`'s `--archive-areas` above already
  includes `non-free-firmware`, so add the specific firmware package your
  test hardware needs to `neuroclaw.list.chroot` if WiFi doesn't come up.
