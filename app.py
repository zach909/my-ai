#!/usr/bin/env python3
"""app.py -- start NeuroClaw's interface with Python:  python3 app.py

It does what `node --run app` does, by running the same file (scripts/app.mjs): build, then open the app in its own
window, or in this terminal when no window can open. The app itself runs on Node, so this finds Node first, also in the
places a terminal knows and a double click does not (nvm, fnm, Volta, Homebrew).

Every flag goes on to the app: --terminal, --quiet, --stop, --rebuild, --hardware=...
NEUROCLAW_NODE=/path/to/node picks the Node to use. Python standard library only.
"""
import glob
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
OLDEST_NODE = 22
HELP = """python3 app.py              open NeuroClaw in its own window
python3 app.py --terminal   use it in this terminal, no window
python3 app.py --quiet      run it in the background; the terminal can be closed
python3 app.py --stop       stop it
python3 app.py --rebuild    build the window program again
Other flags go to the app as they are."""


def newest_first(paths):
    return sorted(paths, key=lambda p: [int(n) for n in re.findall(r"\d+", p)], reverse=True)


def node_places(env, home, windows=False):
    """Where Node may be, in the order they are tried."""
    if env.get("NEUROCLAW_NODE"):
        return [env["NEUROCLAW_NODE"]]
    places = [shutil.which("node", path=env.get("PATH", ""))]
    if windows:
        places += [os.path.join(env[k], "nodejs", "node.exe") for k in ("ProgramFiles", "ProgramFiles(x86)") if env.get(k)]
    else:
        nvm = env.get("NVM_DIR") or os.path.join(home, ".nvm")
        fnm = env.get("FNM_DIR") or os.path.join(env.get("XDG_DATA_HOME") or os.path.join(home, ".local", "share"), "fnm")
        places += newest_first(glob.glob(os.path.join(glob.escape(nvm), "versions", "node", "*", "bin", "node")))
        places += newest_first(glob.glob(os.path.join(glob.escape(fnm), "node-versions", "*", "installation", "bin", "node")))
        places += [os.path.join(home, ".volta", "bin", "node"), "/usr/local/bin/node", "/opt/homebrew/bin/node", "/usr/bin/node"]
    return list(dict.fromkeys(p for p in places if p))


def node_version(node):
    """The version of this Node, like (22, 24, 0), or None when it does not run."""
    try:
        out = subprocess.run([node, "--version"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    m = re.match(r"v(\d+)\.(\d+)\.(\d+)", out.decode("utf-8", "replace"))
    return tuple(int(n) for n in m.groups()) if m else None


def find_node(places):
    """The first Node that is new enough, and what was found that is too old."""
    old = None
    for place in places:
        version = node_version(place)
        if version and version[0] >= OLDEST_NODE:
            return place, None
        if version and not old:
            old = "Node {} at {} is too old".format(".".join(map(str, version)), place)
    return None, old


def main(args):
    if "--help" in args or "-h" in args:
        print(HELP)
        return 0
    env = dict(os.environ)
    node, old = find_node(node_places(env, os.path.expanduser("~"), os.name == "nt"))
    if not node:
        print("[app] {}. NeuroClaw needs Node {} or newer: https://nodejs.org".format(old or "Node was not found", OLDEST_NODE), file=sys.stderr)
        return 1
    # Scripts that start plain `node` get this one too.
    env["PATH"] = os.pathsep.join(p for p in (os.path.dirname(os.path.abspath(node)), env.get("PATH")) if p)
    command = [node, os.path.join(ROOT, "scripts", "app.mjs")] + args
    os.chdir(ROOT)
    if os.name != "nt":
        os.execve(node, command, env)  # Node takes this process's place: Ctrl+C, the terminal and the exit code are the app's own.
    app = subprocess.Popen(command, env=env)
    while True:
        try:
            return app.wait()
        except KeyboardInterrupt:
            pass  # Ctrl+C reached the app too; wait for it to close.


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
