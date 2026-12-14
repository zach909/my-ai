"""Desktop plugin: the AI's own workspace and input routing, on any Linux desktop.

The AI gets its own workspace with its own input devices (pointer + keyboard)
where the desktop allows it, so it never steals the user's cursor or keyboard
focus. This used to be GNOME only (gsettings, GNOME Shell's Eval and a GNOME
Shell extension); it now finds the desktop and drives its workspaces through
that desktop's own interface:

  kde       KWin over D-Bus (org.kde.KWin /VirtualDesktopManager), via busctl.
            Works on Plasma under Wayland and X11.
  gnome     Mutter: gsettings for adding and naming, EWMH (wmctrl/xdotool)
            for switching and moving, Shell.Eval where it is still allowed.
  sway, i3  The i3 IPC socket, spoken directly (sway uses the same protocol).
  hyprland  Hyprland's request socket, spoken directly.
  ewmh      Any other X11 window manager: XFCE, MATE, Cinnamon, Budgie, LXQt,
            Openbox, Fluxbox, KDE or GNOME on Xorg (wmctrl, else xdotool).
  none      Nothing reachable: it says so.

The TypeScript twin is models && skills/core/desktop/workspaces.ts.

Input isolation uses xinput (any X11 desktop). On Wayland no program can take
another's input devices, so isolation reports that it is unavailable there.
"""

from __future__ import annotations
import subprocess, shutil, os, json, time, re, socket, struct
from typing import Any, Dict, List, Optional, Tuple
from .plugin_base import Plugin
from .plugin_terminal import _is_blocked


def _run(cmd: list, timeout: int = 5) -> Optional[str]:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.stdout.strip() if r.returncode == 0 else None
    except Exception:
        return None


def _safe_workspace(workspace: Any) -> int:
    try:
        if isinstance(workspace, bool):
            raise ValueError()
        val = int(workspace)
        if val < 0 or val > 1000:
            raise ValueError()
        return val
    except (TypeError, ValueError):
        raise ValueError("Security Error: Invalid workspace index.")


def _safe_window_id(window_id: str) -> str:
    if not isinstance(window_id, str):
        raise ValueError("Security Error: window_id must be a string.")
    if not window_id:
        raise ValueError("Security Error: window_id cannot be empty.")
    if window_id.startswith("-"):
        raise ValueError("Security Error: Potential argument injection detected in window_id.")
    if not re.match(r"^(0x)?[a-fA-F0-9_]+$", window_id) and not re.match(r"^\d+$", window_id) and not re.match(r"^[a-zA-Z0-9_xX][a-zA-Z0-9_xX-]*$", window_id):
        raise ValueError("Security Error: Invalid window_id format.")
    return window_id


def _safe_workspace_name(name: str) -> str:
    if not isinstance(name, str):
        raise ValueError("Security Error: workspace name must be a string.")
    if len(name) > 100:
        raise ValueError("Security Error: workspace name is too long.")
    if name.startswith("-"):
        raise ValueError("Security Error: Potential argument injection in workspace name.")
    if any(ord(c) < 32 or ord(c) == 127 for c in name):
        raise ValueError("Security Error: workspace name contains invalid characters.")
    return name


# ─── Workspace backends: one per desktop family ──────────────────────────────

class WorkspaceError(Exception):
    """A desktop could not do what was asked; the message says why."""


def _desktop_names(env) -> List[str]:
    out = []
    for v in (env.get("XDG_CURRENT_DESKTOP"), env.get("XDG_SESSION_DESKTOP"), env.get("DESKTOP_SESSION")):
        out += [p.strip().lower() for p in str(v or "").split(":") if p.strip()]
    return out


class _NoWorkspaces:
    kind = "none"
    label = "simulated"

    def __init__(self, reason: str) -> None:
        self.reason = reason

    def list(self) -> List[dict]:
        return []

    def current(self) -> int:
        return 0

    def switch(self, index: int) -> None:
        raise WorkspaceError(self.reason)

    def add(self, name: Optional[str] = None) -> int:
        raise WorkspaceError(self.reason)

    def remove(self, index: int) -> None:
        raise WorkspaceError(self.reason)

    def move_window(self, window_id: str, index: int) -> None:
        raise WorkspaceError(self.reason)


class _EwmhWorkspaces:
    """Any X11 window manager, through the EWMH requests wmctrl and xdotool send."""

    kind = "ewmh"

    def __init__(self, label: str = "X11 window manager (EWMH)") -> None:
        self.label = label

    @staticmethod
    def available() -> bool:
        if shutil.which("wmctrl"):
            return _run(["wmctrl", "-d"], timeout=3) is not None
        if shutil.which("xdotool"):
            return _run(["xdotool", "get_num_desktops"], timeout=3) is not None
        return False

    def list(self) -> List[dict]:
        if shutil.which("wmctrl"):
            r = _run(["wmctrl", "-d"])
            out = []
            for line in (r or "").splitlines():
                parts = line.split(None, 9)
                if len(parts) >= 2 and parts[0].isdigit():
                    name = parts[-1] if len(parts) >= 10 else f"Desktop {int(parts[0]) + 1}"
                    out.append({"index": int(parts[0]), "name": name, "active": parts[1] == "*"})
            return out
        n = _run(["xdotool", "get_num_desktops"]) if shutil.which("xdotool") else None
        cur = _EwmhWorkspaces.current(self)
        return [{"index": i, "name": f"Desktop {i + 1}", "active": i == cur} for i in range(int(n or 0))]

    def current(self) -> int:
        if shutil.which("xdotool"):
            r = _run(["xdotool", "get_desktop"])
            if r and r.isdigit():
                return int(r)
        return next((w["index"] for w in _EwmhWorkspaces.list(self) if w["active"]), 0)

    def _count(self) -> int:
        return len(self.list())

    def switch(self, index: int) -> None:
        if index >= self._count():
            raise WorkspaceError(f"Workspace {index} does not exist")
        if shutil.which("wmctrl"):
            if _run(["wmctrl", "-s", str(index)]) is None:
                raise WorkspaceError("wmctrl could not switch workspace")
        elif _run(["xdotool", "set_desktop", str(index)]) is None:
            raise WorkspaceError("xdotool could not switch workspace")

    def add(self, name: Optional[str] = None) -> int:
        n = self._count()
        ok = _run(["wmctrl", "-n", str(n + 1)]) if shutil.which("wmctrl") else _run(["xdotool", "set_num_desktops", str(n + 1)])
        for _ in range(20):
            if self._count() > n:
                return n
            time.sleep(0.05)
        raise WorkspaceError("The window manager did not add a workspace" + ("" if ok is not None else " (the request failed)"))

    def remove(self, index: int) -> None:
        n = self._count()
        if n <= 1:
            raise WorkspaceError("Cannot remove last workspace")
        if index != n - 1:
            raise WorkspaceError("An X11 window manager can only drop the last workspace")
        if shutil.which("wmctrl"):
            _run(["wmctrl", "-n", str(n - 1)])
        else:
            _run(["xdotool", "set_num_desktops", str(n - 1)])

    def move_window(self, window_id: str, index: int) -> None:
        if shutil.which("wmctrl"):
            if _run(["wmctrl", "-ir", window_id, "-t", str(index)]) is None:
                raise WorkspaceError("wmctrl could not move the window")
        elif shutil.which("xdotool"):
            if _run(["xdotool", "set_desktop_for_window", window_id, str(index)]) is None:
                raise WorkspaceError("xdotool could not move the window")
        else:
            raise WorkspaceError("Moving windows on X11 needs wmctrl or xdotool")


class _GnomeWorkspaces(_EwmhWorkspaces):
    """GNOME (Mutter): gsettings to add and name, EWMH to switch and move (Mutter publishes it to X11 and XWayland)."""

    kind = "gnome"
    label = "GNOME (Mutter)"
    PREFS = "org.gnome.desktop.wm.preferences"

    def __init__(self) -> None:
        pass

    def _ewmh(self) -> bool:
        return _EwmhWorkspaces.available()

    def _dynamic(self) -> bool:
        return (_run(["gsettings", "get", "org.gnome.mutter", "dynamic-workspaces"]) or "").strip() == "true"

    def _names(self) -> List[str]:
        r = _run(["gsettings", "get", self.PREFS, "workspace-names"]) or ""
        r = r.strip()
        if r.startswith("@as "):
            r = r[4:]
        return [m.replace("\\'", "'") for m in re.findall(r"'((?:[^'\\]|\\.)*)'", r)]

    def _count(self) -> int:
        if self._ewmh():
            n = len(_EwmhWorkspaces.list(self))
            if n:
                return n
        r = _run(["gsettings", "get", self.PREFS, "num-workspaces"])
        return int(r) if r and r.isdigit() else 1

    def _eval(self, js: str) -> Optional[str]:
        # GNOME 41+ refuses Shell.Eval outside unsafe mode; then this answers "(false, '')".
        if not shutil.which("gdbus"):
            return None
        r = _run(["gdbus", "call", "--session", "--dest", "org.gnome.Shell", "--object-path", "/org/gnome/Shell",
                  "--method", "org.gnome.Shell.Eval", js])
        return r if r and r.startswith("(true") else None

    def list(self) -> List[dict]:
        names = self._names()
        cur = self.current()
        return [{"index": i, "name": names[i] if i < len(names) and names[i] else f"Desktop {i + 1}", "active": i == cur}
                for i in range(self._count())]

    def current(self) -> int:
        if self._ewmh():
            return _EwmhWorkspaces.current(self)
        r = self._eval("global.workspace_manager.get_active_workspace_index()")
        m = re.search(r"'(\d+)'", r or "")
        return int(m.group(1)) if m else 0

    def switch(self, index: int) -> None:
        if self._ewmh():
            _EwmhWorkspaces.switch(self, index)
            return
        if self._eval(f"global.workspace_manager.get_workspace_by_index({index}).activate(global.get_current_time())") is None:
            raise WorkspaceError("GNOME would not switch workspace: no wmctrl/xdotool, and Shell.Eval is locked (GNOME 41+)")

    def add(self, name: Optional[str] = None) -> int:
        n = self._count()
        if self._dynamic():
            index = n - 1  # Mutter keeps one empty workspace at the end and adds another once it is used
        else:
            if _run(["gsettings", "set", self.PREFS, "num-workspaces", str(n + 1)]) is None:
                raise WorkspaceError("gsettings could not add a workspace")
            index = n
        if name:
            names = self._names()
            while len(names) < index + 1:
                names.append(f"Desktop {len(names) + 1}")
            names[index] = name
            gv = ", ".join("'" + n.replace("\\", "\\\\").replace("'", "\\'") + "'" for n in names)
            _run(["gsettings", "set", self.PREFS, "workspace-names", f"[{gv}]"])
        return index

    def remove(self, index: int) -> None:
        if self._dynamic():
            raise WorkspaceError("GNOME manages its workspaces itself (dynamic workspaces)")
        n = self._count()
        if n <= 1:
            raise WorkspaceError("Cannot remove last workspace")
        if index != n - 1:
            raise WorkspaceError("GNOME can only drop the last workspace this way")
        _run(["gsettings", "set", self.PREFS, "num-workspaces", str(n - 1)])


class _KdeWorkspaces:
    """KDE Plasma: KWin's own D-Bus interface, through busctl (systemd's D-Bus tool)."""

    kind = "kde"
    label = "KDE Plasma (KWin)"
    BASE = ["busctl", "--user", "--json=short"]
    DEST = ["org.kde.KWin", "/VirtualDesktopManager"]
    IFACE = "org.kde.KWin.VirtualDesktopManager"

    def __init__(self, fallback: Optional[_EwmhWorkspaces] = None) -> None:
        self.ewmh = fallback

    def _prop(self, name: str) -> Any:
        r = _run(self.BASE + ["get-property"] + self.DEST + [self.IFACE, name])
        if r is None:
            raise WorkspaceError("KWin did not answer on D-Bus")
        return json.loads(r)["data"]

    def reachable(self) -> bool:
        if not shutil.which("busctl"):
            return False
        try:
            self._prop("count")
            return True
        except (WorkspaceError, ValueError, KeyError):
            return False

    def _desktops(self) -> List[Tuple[int, str, str]]:
        return sorted(((int(p), str(i), str(n)) for p, i, n in self._prop("desktops")), key=lambda d: d[0])

    def list(self) -> List[dict]:
        cur = self._prop("current")
        return [{"index": k, "name": n or f"Desktop {k + 1}", "active": i == cur} for k, (_, i, n) in enumerate(self._desktops())]

    def current(self) -> int:
        cur = self._prop("current")
        return next((k for k, (_, i, _n) in enumerate(self._desktops()) if i == cur), 0)

    def switch(self, index: int) -> None:
        ds = self._desktops()
        if index >= len(ds):
            raise WorkspaceError(f"Workspace {index} does not exist")
        if _run(["busctl", "--user", "set-property"] + self.DEST + [self.IFACE, "current", "s", ds[index][1]]) is None:
            raise WorkspaceError("KWin refused to switch desktop")

    def add(self, name: Optional[str] = None) -> int:
        n = len(self._desktops())
        if _run(["busctl", "--user", "call"] + self.DEST + [self.IFACE, "createDesktop", "us", str(n), name or f"Desktop {n + 1}"]) is None:
            raise WorkspaceError("KWin refused to add a desktop")
        return n

    def remove(self, index: int) -> None:
        ds = self._desktops()
        if len(ds) <= 1:
            raise WorkspaceError("Cannot remove last workspace")
        if index >= len(ds):
            raise WorkspaceError(f"Workspace {index} does not exist")
        if _run(["busctl", "--user", "call"] + self.DEST + [self.IFACE, "removeDesktop", "s", ds[index][1]]) is None:
            raise WorkspaceError("KWin refused to remove the desktop")

    def move_window(self, window_id: str, index: int) -> None:
        # KWin has no D-Bus call to move another program's window; X11/XWayland windows take the EWMH request.
        if not self.ewmh:
            raise WorkspaceError("On Plasma under Wayland only X11 (XWayland) windows can be moved from outside")
        self.ewmh.move_window(window_id, index)


def _i3_request(path: str, msg_type: int, payload: str = "") -> Any:
    body = payload.encode("utf-8")
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
        s.settimeout(3)
        s.connect(path)
        s.sendall(b"i3-ipc" + struct.pack("<II", len(body), msg_type) + body)
        buf = b""
        while len(buf) < 14 or len(buf) < 14 + struct.unpack("<I", buf[6:10])[0]:
            chunk = s.recv(65536)
            if not chunk:
                break
            buf += chunk
    n = struct.unpack("<I", buf[6:10])[0]
    return json.loads(buf[14:14 + n].decode("utf-8"))


class _I3Workspaces:
    """sway and i3, over the i3 IPC socket. Indexes are their workspace numbers."""

    def __init__(self, path: str, kind: str = "sway") -> None:
        self.path = path
        self.kind = kind
        self.label = kind

    def _cmd(self, cmd: str) -> None:
        r = _i3_request(self.path, 0, cmd)
        bad = [x for x in r if not x.get("success")]
        if bad:
            raise WorkspaceError(f"{self.kind}: {bad[0].get('error', 'command failed')}")

    def _raw(self) -> List[dict]:
        return sorted(_i3_request(self.path, 1), key=lambda w: w["num"])

    def list(self) -> List[dict]:
        return [{"index": w["num"], "name": w["name"], "active": bool(w.get("focused"))} for w in self._raw()]

    def current(self) -> int:
        return next((w["num"] for w in self._raw() if w.get("focused")), 1)

    def switch(self, index: int) -> None:
        self._cmd(f"workspace number {index}")

    def add(self, name: Optional[str] = None) -> int:
        nums = [w["num"] for w in self._raw() if w["num"] >= 0]
        return max(nums, default=0) + 1  # created the moment something goes there

    def remove(self, index: int) -> None:
        raise WorkspaceError(f"{self.kind} removes a workspace by itself once nothing is on it")

    def move_window(self, window_id: str, index: int) -> None:
        if window_id.lower().startswith("0x"):
            crit = f"id={int(window_id, 16)}"
        elif window_id.isdigit():
            crit = f"con_id={window_id}" if self.kind == "sway" else f"id={window_id}"
        else:
            raise WorkspaceError(f"Not a {self.kind} window id: {window_id}")
        self._cmd(f"[{crit}] move container to workspace number {index}")


def _hypr_socket(env) -> Optional[str]:
    sig = env.get("HYPRLAND_INSTANCE_SIGNATURE")
    if not sig or "/" in sig:
        return None
    for base in (os.path.join(env.get("XDG_RUNTIME_DIR", ""), "hypr") if env.get("XDG_RUNTIME_DIR") else None, "/tmp/hypr"):
        if base and os.path.exists(os.path.join(base, sig, ".socket.sock")):
            return os.path.join(base, sig, ".socket.sock")
    return None


def _hypr_request(path: str, req: str) -> str:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
        s.settimeout(3)
        s.connect(path)
        s.sendall(req.encode("utf-8"))
        chunks = []
        while True:
            c = s.recv(65536)
            if not c:
                break
            chunks.append(c)
    return b"".join(chunks).decode("utf-8")


class _HyprlandWorkspaces:
    kind = "hyprland"
    label = "Hyprland"

    def __init__(self, path: str) -> None:
        self.path = path

    def _dispatch(self, args: str) -> None:
        r = _hypr_request(self.path, f"dispatch {args}").strip()
        if r != "ok":
            raise WorkspaceError(f"Hyprland: {r}")

    def list(self) -> List[dict]:
        active = json.loads(_hypr_request(self.path, "j/activeworkspace"))["id"]
        ws = [w for w in json.loads(_hypr_request(self.path, "j/workspaces")) if w["id"] > 0]
        return [{"index": w["id"], "name": w["name"], "active": w["id"] == active} for w in sorted(ws, key=lambda w: w["id"])]

    def current(self) -> int:
        return json.loads(_hypr_request(self.path, "j/activeworkspace"))["id"]

    def switch(self, index: int) -> None:
        self._dispatch(f"workspace {index}")

    def add(self, name: Optional[str] = None) -> int:
        return max((w["index"] for w in self.list()), default=0) + 1

    def remove(self, index: int) -> None:
        raise WorkspaceError("Hyprland removes a workspace by itself once nothing is on it")

    def move_window(self, window_id: str, index: int) -> None:
        if not re.match(r"^0x[0-9a-fA-F]+$", window_id):
            raise WorkspaceError(f"Not a Hyprland window address: {window_id}")
        self._dispatch(f"movetoworkspacesilent {index},address:{window_id}")


def pick_workspaces(env=None):
    """Find the workspace backend for this session. Never raises: with nothing to drive it says why."""
    env = os.environ if env is None else env
    names = _desktop_names(env)
    hypr = _hypr_socket(env)
    if hypr:
        return _HyprlandWorkspaces(hypr)
    if env.get("SWAYSOCK") and os.path.exists(env["SWAYSOCK"]):
        return _I3Workspaces(env["SWAYSOCK"], "sway")
    if env.get("I3SOCK") and os.path.exists(env["I3SOCK"]):
        return _I3Workspaces(env["I3SOCK"], "i3")
    if any(n == "kde" or n.startswith("plasma") for n in names):
        kde = _KdeWorkspaces(_EwmhWorkspaces() if env.get("DISPLAY") else None)
        if kde.reachable():
            return kde
    if any(n == "gnome" or n.startswith("gnome-") or n in ("ubuntu", "pop") for n in names) and shutil.which("gsettings"):
        return _GnomeWorkspaces()
    if "i3" in names and shutil.which("i3"):
        path = _run(["i3", "--get-socketpath"], timeout=3)
        if path and os.path.exists(path):
            return _I3Workspaces(path, "i3")
    if env.get("DISPLAY") and _EwmhWorkspaces.available():
        return _EwmhWorkspaces(f"{names[0]} (EWMH)" if names else "X11 window manager (EWMH)")
    if env.get("WAYLAND_DISPLAY"):
        return _NoWorkspaces(f"This Wayland desktop ({names[0] if names else 'unknown'}) has no workspace interface this can reach. "
                             "KDE Plasma, GNOME, sway, i3, Hyprland and any X11 window manager are covered.")
    if env.get("DISPLAY"):
        return _NoWorkspaces("The X11 display has no window manager with workspaces, or neither wmctrl nor xdotool is installed.")
    return _NoWorkspaces("There is no graphical session, so there are no workspaces.")


def _xinput_available() -> bool:
    return shutil.which("xinput") is not None


def _get_xinput_devices() -> List[dict]:
    """Enumerate xinput devices with their master/slave status.

    Floating (unmastered) devices are listed by `xinput list --long` after
    all master/slave trees, tagged "floating slave" -- since that text still
    contains the substring "slave", a plain `"slave" in line` check used to
    misattribute every floating device as a slave of whichever master was
    last seen (in practice, always the keyboard master, since xinput lists
    it after the pointer master). A floating device isn't a slave of
    anything by definition, so it's tracked here as its own top-level
    pseudo-master entry (`type: "floating"`, no slaves) instead of being
    nested under the wrong master.
    """
    if not _xinput_available():
        return []
    r = _run(["xinput", "list", "--long"], timeout=3)
    if not r:
        return []
    devices = []
    current_master = None
    for line in r.split("\n"):
        if "floating" in line.lower() and "slave" in line.lower():
            m = re.search(r"id=(\d+)", line)
            if m:
                devices.append({"id": int(m.group(1)), "type": "floating", "name": line.strip(), "slaves": []})
        elif "master" in line.lower() and "pointer" in line.lower():
            m = re.search(r"id=(\d+)", line)
            if m:
                current_master = {"id": int(m.group(1)), "type": "pointer", "name": line.strip(), "slaves": []}
                devices.append(current_master)
        elif "master" in line.lower() and "keyboard" in line.lower():
            m = re.search(r"id=(\d+)", line)
            if m:
                current_master = {"id": int(m.group(1)), "type": "keyboard", "name": line.strip(), "slaves": []}
                devices.append(current_master)
        elif "slave" in line.lower() and current_master:
            m = re.search(r"id=(\d+)", line)
            if m:
                current_master["slaves"].append({"id": int(m.group(1)), "name": line.strip()})
    return devices


class DesktopPlugin(Plugin):
    """The AI's own workspace and input isolation, on whatever desktop this is.

    The AI gets:
      - Its own workspace ("AI Desktop" where the desktop keeps names)
      - Virtual pointer + keyboard (xinput masters, on X11)
      - Physical device isolation so the user's input is never stolen (X11)

    Usage:
      plugin = DesktopPlugin()
      plugin.call("init_ai_workspace")
      plugin.call("create_virtual_devices")
      plugin.call("focus_ai")
      # AI does its work...
      plugin.call("focus_user")

    The workspace backend is found on first use (see pick_workspaces()), so
    importing or discovering this plugin never touches the desktop.
    """

    name = "desktop"
    description = "The AI's own workspace and input isolation on any Linux desktop (KDE, GNOME, sway, i3, Hyprland, X11)."

    def __init__(self) -> None:
        # Plugin.__init__() calls self._setup() immediately, so this state
        # must exist before that runs -- set here, then hand off to the
        # base class for the rest (self.tools = {}, self._setup(), self.
        # _active = True).
        self._ai_ws: int = -1
        self._user_ws: int = 0
        self._virtual_pointer_id: Optional[int] = None
        self._virtual_keyboard_id: Optional[int] = None
        self._floated_devices: List[dict] = []
        self._backend = None
        super().__init__()

    @property
    def backend(self):
        """The desktop's workspace backend, found once on first use."""
        if self._backend is None:
            self._backend = pick_workspaces()
        return self._backend

    def _setup(self) -> None:
        self.tools = {
            "list_workspaces":          self._list_workspaces,
            "switch_workspace":         self._switch_workspace,
            "current_workspace":        self._current_workspace,
            "add_workspace":            self._add_workspace,
            "remove_workspace":         self._remove_workspace,
            "move_window":              self._move_window,
            "launch_on_desktop":        self._launch_on_desktop,
            "focus_user":               self._focus_user,
            "focus_ai":                 self._focus_ai,
            "init_ai_workspace":        self._init_ai_workspace,
            "create_virtual_devices":   self._create_virtual_devices,
            "destroy_virtual_devices":  self._destroy_virtual_devices,
            "isolate_input":            self._isolate_input,
            "restore_input":            self._restore_input,
            "list_physical_devices":    self._list_physical_devices,
            "status":                   self._status,
            "ai_workspace_idx":         lambda: self._ai_ws,
            "desktop":                  lambda: {"kind": self.backend.kind, "label": self.backend.label},
        }

    def status(self):
        return {
            "name": self.name,
            "active": self._active,
            "tools": list(self.tools),
            "ai_workspace": self._ai_ws,
            "virtual_pointer": self._virtual_pointer_id is not None,
            "virtual_keyboard": self._virtual_keyboard_id is not None,
            "xinput_available": _xinput_available(),
        }

    # ─── Workspace Management ───────────────────────────────────────────

    def _list_workspaces(self) -> List[dict]:
        try:
            return [dict(w, is_ai=w["index"] == self._ai_ws) for w in self.backend.list()]
        except (WorkspaceError, OSError, ValueError):
            return []

    def _current_workspace(self) -> int:
        try:
            return self.backend.current()
        except (WorkspaceError, OSError, ValueError):
            return 0

    def _validate_workspace_index(self, index: int) -> int:
        try:
            if isinstance(index, bool):
                raise ValueError()
            val = int(index)
        except (ValueError, TypeError):
            raise ValueError("Security Error: workspace index must be an integer.")
        if val < 0 or val > 1000:
            raise ValueError("Security Error: workspace index must be a non-negative integer within range.")
        return val

    def _validate_window_id(self, window_id: str) -> str:
        if not isinstance(window_id, str):
            raise ValueError("Security Error: window_id must be a string.")
        cleaned = window_id.strip()
        if cleaned.startswith("-"):
            raise ValueError("Security Error: Potential argument injection detected in window_id.")
        if not re.match(r"^[a-zA-Z0-9_xX][a-zA-Z0-9_xX-]*$", cleaned):
            raise ValueError("Security Error: Invalid characters in window_id.")
        return cleaned

    def _switch_workspace(self, index: int) -> str:
        try:
            index = self._validate_workspace_index(index)
            index = _safe_workspace(index)
        except ValueError as e:
            raise ValueError(f"Security Error: Invalid workspace index: {e}") from e
        try:
            self.backend.switch(index)
        except (WorkspaceError, OSError, ValueError) as e:
            return f"ERROR: {e}"
        return f"Switched to workspace {index} ({self.backend.label})"

    def _add_workspace(self, name: Optional[str] = None) -> Any:
        if name:
            name = _safe_workspace_name(name)
        try:
            return self.backend.add(name)
        except (WorkspaceError, OSError, ValueError) as e:
            return f"ERROR: {e}"

    def _remove_workspace(self, index: int) -> str:
        try:
            index = self._validate_workspace_index(index)
            index = _safe_workspace(index)
        except ValueError as e:
            raise ValueError(f"Security Error: Invalid workspace index: {e}") from e
        if index == self._ai_ws:
            self._destroy_virtual_devices()
            self._ai_ws = -1
        try:
            if self._current_workspace() == index:
                others = [w["index"] for w in self.backend.list() if w["index"] != index]
                if others:
                    self.backend.switch(others[0])
            self.backend.remove(index)
        except (WorkspaceError, OSError, ValueError) as e:
            return f"ERROR: {e}"
        return f"Removed workspace {index}"

    def _move_window(self, window_id: str, workspace: int) -> str:
        try:
            window_id = self._validate_window_id(window_id)
            window_id = _safe_window_id(window_id)
        except ValueError as e:
            raise ValueError(f"Security Error: Invalid window ID format: {e}") from e

        try:
            workspace = self._validate_workspace_index(workspace)
            workspace = _safe_workspace(workspace)
        except ValueError as e:
            raise ValueError(f"Security Error: Invalid workspace index: {e}") from e

        try:
            self.backend.move_window(window_id, workspace)
        except (WorkspaceError, OSError, ValueError) as e:
            return f"ERROR: {e}"
        return f"Moved window {window_id} to workspace {workspace}"

    def _launch_on_desktop(self, cmd: str, workspace: int = None) -> str:
        if _is_blocked(cmd):
            return "Blocked: destructive command pattern detected"
        if workspace is not None:
            try:
                workspace = self._validate_workspace_index(workspace)
                workspace = _safe_workspace(workspace)
            except ValueError as e:
                raise ValueError(f"Security Error: Invalid workspace index: {e}") from e
        else:
            workspace = self._init_ai_workspace()
        cur = self._current_workspace()
        moved = workspace >= 0 and cur != workspace and not self._switch_workspace(workspace).startswith("ERROR")
        subprocess.Popen(cmd, shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if moved:
            time.sleep(0.5)
            self._switch_workspace(cur)
        return f"Launched '{cmd}' on workspace {workspace}"

    def _focus_user(self) -> str:
        return self._switch_workspace(self._user_ws)

    def _focus_ai(self) -> str:
        if self._ai_ws < 0:
            self._init_ai_workspace()
        return self._switch_workspace(self._ai_ws)

    # ─── AI Workspace Initialization ──────────────────────────────────────

    def _init_ai_workspace(self) -> int:
        """Create or find the AI's own workspace; -1 when this desktop has none to give."""
        if self._ai_ws >= 0:
            return self._ai_ws
        try:
            self._user_ws = self.backend.current()
            self._ai_ws = self.backend.add("AI Desktop")
        except (WorkspaceError, OSError, ValueError):
            self._ai_ws = -1
        return self._ai_ws

    # ─── Virtual Input Devices ───────────────────────────────────────────

    def _create_virtual_devices(self) -> dict:
        """Create virtual pointer + keyboard for the AI workspace."""
        if self._ai_ws < 0:
            self._init_ai_workspace()

        # xinput virtual masters (any X11 desktop)
        if _xinput_available():
            self._virtual_pointer_id = self._create_xinput_master("AI Virtual Pointer")
            self._virtual_keyboard_id = self._create_xinput_master("AI Virtual Keyboard")
            return {
                "pointer": self._virtual_pointer_id,
                "keyboard": self._virtual_keyboard_id,
                "method": "xinput",
            }

        # Method 3: No isolation available, but we still have a workspace
        return {
            "pointer": None,
            "keyboard": None,
            "method": "none",
            "note": "No virtual device method available. AI will share user's input.",
        }

    def _create_xinput_master(self, name: str) -> Optional[int]:
        """Create an xinput master device (pointer/keyboard pair)."""
        r = _run(["xinput", "create-master", name], timeout=5)
        if r is None:
            return None
        # Find the newly created master by name
        devices = _get_xinput_devices()
        for d in devices:
            if name in d["name"]:
                return d["id"]
        return None

    def _destroy_virtual_devices(self) -> dict:
        """Destroy all virtual input devices."""
        results = []

        # xinput
        if _xinput_available():
            if self._virtual_pointer_id:
                _run(["xinput", "remove-master", str(self._virtual_pointer_id)], timeout=3)
                results.append("xinput-pointer")
            if self._virtual_keyboard_id:
                _run(["xinput", "remove-master", str(self._virtual_keyboard_id)], timeout=3)
                results.append("xinput-keyboard")

        self._virtual_pointer_id = None
        self._virtual_keyboard_id = None
        return {"destroyed": results}

    # ─── Input Isolation ────────────────────────────────────────────────

    def _isolate_input(self) -> dict:
        """Isolate physical input devices to the user's workspace.

        On X11, this floats all physical slave devices from the virtual core
        and attaches them to a new master that only operates on the user's
        workspace.

        On Wayland no program may take another's input devices, so this
        reports that isolation is unavailable there.

        Returns:
            dict with 'isolated' bool, 'method' str, 'devices' list
        """
        if not _xinput_available():
            return {"isolated": False, "method": "none",
                    "note": "xinput not available for device isolation"}

        devices = _get_xinput_devices()
        floated = []

        for master in devices:
            if master["type"] == "floating":
                continue
            for slave in master.get("slaves", []):
                # Skip XTEST and virtual-core-synthesized pseudo-devices
                # (e.g. "Virtual core XTEST pointer") -- both substrings
                # describe the *slave's own name*, not the master it's
                # currently attached to. Checking master["name"] here would
                # match every default master ("Virtual core pointer"/
                # "Virtual core keyboard"), skipping every real physical
                # device attached to them -- the overwhelmingly common case
                # before any dedicated AI master has been created.
                if "XTEST" in slave["name"] or "Virtual core" in slave["name"]:
                    continue
                # Float the slave device from its current master
                _run(["xinput", "float", str(slave["id"])], timeout=3)
                floated.append(slave["name"])
                # Record the device's type *now*, while it's still attached
                # and its type is unambiguous -- once floating, xinput's own
                # listing no longer distinguishes pointer from keyboard, so
                # this is the only reliable point to capture it for restore.
                self._floated_devices.append({"id": slave["id"], "name": slave["name"], "type": master["type"]})

        if floated:
            return {"isolated": True, "method": "xinput", "floated": floated}
        return {"isolated": True, "method": "xinput", "note": "No slave devices to float"}

    def _restore_input(self) -> dict:
        """Restore physical input devices to the user.

        Reattaches devices this instance floated via `_isolate_input()` back
        to the matching-type virtual core master, using the type recorded at
        float time. Only devices this instance actually floated are
        restored -- `xinput`'s "floating slave" listing doesn't retain
        whether a floating device was originally a pointer or keyboard, so
        re-deriving type from a fresh query at restore time is unreliable
        (it previously matched every floating device against whichever
        master happened to be last in the device list, silently reattaching
        e.g. a floated mouse to the keyboard master).
        """
        if not _xinput_available():
            return {"restored": False, "method": "none"}

        if not self._floated_devices:
            return {"restored": False, "method": "xinput", "note": "No devices were floated by this session"}

        devices = _get_xinput_devices()
        restored = []
        for floated in self._floated_devices:
            target_master = next(
                (m["id"] for m in devices if m["type"] == floated["type"] and "Virtual core" in m["name"]),
                None,
            )
            if target_master:
                _run(["xinput", "reattach", str(floated["id"]), str(target_master)], timeout=3)
                restored.append(floated["name"])

        self._floated_devices = []
        if restored:
            return {"restored": True, "method": "xinput", "devices": restored}
        return {"restored": False, "method": "xinput", "note": "No matching virtual core master found"}

    def _list_physical_devices(self) -> List[dict]:
        """List all physical input devices detected by the system."""
        devices = []

        # From xinput
        if _xinput_available():
            xdevs = _get_xinput_devices()
            for master in xdevs:
                if master["type"] == "floating":
                    devices.append({
                        "id": master["id"],
                        "name": master["name"],
                        "type": "floating",
                        "master": None,
                    })
                    continue
                for slave in master.get("slaves", []):
                    devices.append({
                        "id": slave["id"],
                        "name": slave["name"],
                        "type": master["type"],
                        "master": master["name"],
                    })

        # Also try to list input devices via /proc/bus/input/devices
        try:
            with open("/proc/bus/input/devices") as f:
                for line in f:
                    if "N: Name=" in line:
                        name = line.split("=", 1)[1].strip().strip('"')
                        if name and not any(d["name"] == name for d in devices):
                            devices.append({
                                "id": len(devices),
                                "name": name,
                                "type": "unknown",
                                "source": "procfs",
                            })
        except (FileNotFoundError, PermissionError):
            pass

        return devices

    def _status(self) -> dict:
        """Return full status of the multi-desktop system."""
        workspaces = self._list_workspaces()
        return {
            "desktop": self.backend.kind,
            "desktop_label": self.backend.label,
            "ai_workspace": self._ai_ws,
            "current_workspace": self._current_workspace(),
            "num_workspaces": len(workspaces),
            "workspaces": workspaces,
            "has_virtual_pointer": self._virtual_pointer_id is not None,
            "has_virtual_keyboard": self._virtual_keyboard_id is not None,
            "xinput_available": _xinput_available(),
            "physical_devices": self._list_physical_devices(),
        }

    def __repr__(self) -> str:
        return f"DesktopPlugin(ai_ws={self._ai_ws}, tools={list(self.tools)})"

    def __del__(self):
        try:
            if self._virtual_pointer_id or self._virtual_keyboard_id:
                self._destroy_virtual_devices()
        except Exception:
            pass
