"""Regression test for DesktopPlugin's xinput input-isolation/restore round-trip.

Run with: python3 -m unittest plugins.test_plugin_desktop -v
(from the repo root, so the `plugins` package resolves).

xinput isn't installed in this sandbox (no X server either), so these tests
drive the real parsing/isolate/restore logic against canned `xinput list
--long` transcripts matching the real, documented output format, with
subprocess.run/shutil.which patched to serve them instead of shelling out.
"""
import subprocess
import unittest
from unittest.mock import patch

from plugins.plugin_desktop import DesktopPlugin, _get_xinput_devices

BEFORE_ISOLATION = """≡ Virtual core pointer                    \tid=2\t[master pointer  (3)]
│   ↳ Virtual core XTEST pointer              \tid=4\t[slave  pointer  (2)]
│   ↳ Logitech USB Mouse                       \tid=10\t[slave  pointer  (2)]
≡ Virtual core keyboard                   \tid=3\t[master keyboard (2)]
    ↳ Virtual core XTEST keyboard              \tid=5\t[slave  keyboard (3)]
    ↳ AT Translated Set 2 keyboard             \tid=11\t[slave  keyboard (3)]
"""

# Both real devices floated -- xinput lists them after all master/slave
# trees, tagged "floating slave", with no master of their own.
AFTER_BOTH_FLOATED = """≡ Virtual core pointer                    \tid=2\t[master pointer  (3)]
│   ↳ Virtual core XTEST pointer              \tid=4\t[slave  pointer  (2)]
≡ Virtual core keyboard                   \tid=3\t[master keyboard (2)]
    ↳ Virtual core XTEST keyboard              \tid=5\t[slave  keyboard (3)]
∼ Logitech USB Mouse                          \tid=10\t[floating slave]
∼ AT Translated Set 2 keyboard                 \tid=11\t[floating slave]
"""

ALREADY_FLOATING_MOUSE = """≡ Virtual core pointer                    \tid=2\t[master pointer  (3)]
│   ↳ Virtual core XTEST pointer              \tid=4\t[slave  pointer  (2)]
≡ Virtual core keyboard                   \tid=3\t[master keyboard (2)]
    ↳ Virtual core XTEST keyboard              \tid=5\t[slave  keyboard (3)]
∼ Logitech USB Mouse                          \tid=10\t[floating slave]
"""


def _fake_which(name):
    return "/usr/bin/xinput" if name == "xinput" else None


class TestXinputDeviceParsing(unittest.TestCase):
    """`_get_xinput_devices()` must not misattribute a floating (unmastered)
    device as a slave of whichever master was last seen -- "floating slave"
    contains the substring "slave", so a plain `"slave" in line` check used
    to nest it under the wrong master (in practice, always the keyboard
    master, since xinput lists it after the pointer master)."""

    @patch("plugins.plugin_desktop.shutil.which", side_effect=_fake_which)
    @patch("plugins.plugin_desktop.subprocess.run")
    def test_floating_device_is_not_nested_under_a_master(self, mock_run, mock_which):
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=ALREADY_FLOATING_MOUSE, stderr="")

        devices = _get_xinput_devices()

        by_type = {d["type"]: d for d in devices if d["type"] != "floating"}
        floating = [d for d in devices if d["type"] == "floating"]

        self.assertEqual(len(floating), 1)
        self.assertEqual(floating[0]["id"], 10)
        # The floating mouse must not appear as a slave of either master.
        all_slave_ids = {s["id"] for m in by_type.values() for s in m["slaves"]}
        self.assertNotIn(10, all_slave_ids)


class TestIsolateInputFloatsDefaultMasterDevices(unittest.TestCase):
    """`_isolate_input()`'s skip check previously tested `master["name"]`
    for "Virtual core" -- true for every default master -- instead of
    `slave["name"]`, so it silently floated nothing at all in the common
    case of no dedicated AI master having been created yet."""

    @patch("plugins.plugin_desktop.shutil.which", side_effect=_fake_which)
    @patch("plugins.plugin_desktop.subprocess.run")
    def test_isolate_floats_real_devices_under_the_default_masters(self, mock_run, mock_which):
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=BEFORE_ISOLATION, stderr="")

        plugin = DesktopPlugin()
        result = plugin.call("isolate_input")

        self.assertTrue(result["isolated"])
        self.assertEqual(len(result.get("floated", [])), 2)
        float_calls = [c.args[0] for c in mock_run.call_args_list if c.args[0][:2] == ["xinput", "float"]]
        self.assertEqual({c[2] for c in float_calls}, {"10", "11"})


class TestRestoreInputReattachesCorrectType(unittest.TestCase):
    """The core regression: reattaching a floated device to a mismatched-
    type virtual core master. Verified end-to-end (isolate, then restore)
    and via a standalone restore call against an already-floating device."""

    def test_isolate_then_restore_reattaches_each_device_to_its_own_type(self):
        floated_ids = set()

        def fake_run(cmd, *a, **kw):
            if cmd[:2] == ["xinput", "list"]:
                stdout = AFTER_BOTH_FLOATED if floated_ids else BEFORE_ISOLATION
            else:
                stdout = ""
            if cmd[:2] == ["xinput", "float"]:
                floated_ids.add(cmd[2])
            return subprocess.CompletedProcess(args=cmd, returncode=0, stdout=stdout, stderr="")

        with patch("plugins.plugin_desktop.shutil.which", side_effect=_fake_which), \
             patch("plugins.plugin_desktop.subprocess.run", side_effect=fake_run) as mock_run:
            plugin = DesktopPlugin()
            plugin.call("isolate_input")
            self.assertEqual(
                {(d["id"], d["type"]) for d in plugin._floated_devices},
                {(10, "pointer"), (11, "keyboard")},
            )

            mock_run.reset_mock()
            result = plugin.call("restore_input")

        reattach_calls = [c.args[0] for c in mock_run.call_args_list if c.args[0][:2] == ["xinput", "reattach"]]
        self.assertTrue(result["restored"])
        # The pointer device (id 10) must go back to the pointer master (id 2),
        # never the keyboard master (id 3) -- and vice versa for the keyboard.
        self.assertIn(["xinput", "reattach", "10", "2"], reattach_calls)
        self.assertIn(["xinput", "reattach", "11", "3"], reattach_calls)
        self.assertNotIn(["xinput", "reattach", "10", "3"], reattach_calls)
        self.assertNotIn(["xinput", "reattach", "11", "2"], reattach_calls)

    @patch("plugins.plugin_desktop.shutil.which", side_effect=_fake_which)
    @patch("plugins.plugin_desktop.subprocess.run")
    def test_restore_without_a_prior_isolate_does_not_guess(self, mock_run, mock_which):
        # A device is already floating (e.g. from some prior process), but
        # *this* instance never floated it -- it must not blindly attempt a
        # reattach based on re-derived (unreliable) type information.
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=ALREADY_FLOATING_MOUSE, stderr="")

        plugin = DesktopPlugin()
        result = plugin.call("restore_input")

        self.assertFalse(result["restored"])
        reattach_calls = [c.args[0] for c in mock_run.call_args_list if c.args[0][:2] == ["xinput", "reattach"]]
        self.assertEqual(reattach_calls, [])


class TestLaunchOnDesktopBlocksDestructiveCommands(unittest.TestCase):
    """launch_on_desktop() shells out via `subprocess.Popen(cmd, shell=True)`
    on a caller-supplied command -- the same execution surface plugin_terminal
    guards with _is_blocked(), but this call site had no guard at all before
    this test was written, silently accepting e.g. `rm -rf /` the same as any
    ordinary launch command."""

    @patch("plugins.plugin_desktop.shutil.which", side_effect=_fake_which)
    @patch("plugins.plugin_desktop.subprocess.run")
    @patch("plugins.plugin_desktop.subprocess.Popen")
    def test_destructive_command_is_blocked_before_popen(self, mock_popen, mock_run, mock_which):
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=BEFORE_ISOLATION, stderr="")

        plugin = DesktopPlugin()
        result = plugin.call("launch_on_desktop", "rm -rf /", workspace=0)

        self.assertIn("Blocked", result)
        mock_popen.assert_not_called()

    @patch("plugins.plugin_desktop.shutil.which", side_effect=_fake_which)
    @patch("plugins.plugin_desktop.subprocess.run")
    @patch("plugins.plugin_desktop.subprocess.Popen")
    def test_ordinary_launch_command_is_not_blocked(self, mock_popen, mock_run, mock_which):
        mock_run.return_value = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=BEFORE_ISOLATION, stderr="")

        plugin = DesktopPlugin()
        # Pass an explicit workspace to avoid exercising the unrelated
        # auto-workspace-detection path, which needs its own tailored
        # `wmctrl -d`-shaped mock output.
        result = plugin.call("launch_on_desktop", "firefox", workspace=0)

        self.assertNotIn("Blocked", result)
        mock_popen.assert_called_once()


class TestDesktopPluginIsAutoDiscovered(unittest.TestCase):
    """DesktopPlugin used to be written as a standalone `class DesktopPlugin:`
    that duplicated Plugin's shape (tools/call/__init__) without actually
    subclassing it. PluginManager.discover()'s `issubclass(obj, Plugin)`
    check silently skipped it as a result -- the whole, fully-implemented
    file was never registered/reachable through the plugin manager despite
    having zero import errors. Confirms both the isinstance/issubclass
    check the real discover() loop makes, and the full discover() call end
    to end."""

    def test_issubclass_of_the_shared_plugin_base(self):
        from plugins.plugin_base import Plugin
        self.assertTrue(issubclass(DesktopPlugin, Plugin))

    def test_discover_registers_desktop(self):
        from plugin_manager.manager import PluginManager
        pm = PluginManager()
        pm.discover()
        self.assertIn("desktop", pm._plugins)
        self.assertIsInstance(pm._plugins["desktop"], DesktopPlugin)
        self.assertEqual(pm._plugins["desktop"].status()["name"], "desktop")


# ─── The workspace backends: every desktop family, not just GNOME ────────────

import json as _json
import os as _os
import socket as _socket
import struct as _struct
import tempfile as _tempfile
import threading as _threading

from plugins import plugin_desktop as pd


def _serve_unix(path, handle):
    """A one-thread Unix socket server that answers each connection with handle(request_bytes) -> reply_bytes."""
    srv = _socket.socket(_socket.AF_UNIX, _socket.SOCK_STREAM)
    srv.bind(path)
    srv.listen(8)

    def loop():
        while True:
            try:
                c, _ = srv.accept()
            except OSError:
                return
            with c:
                data = c.recv(65536)
                c.sendall(handle(data))
    _threading.Thread(target=loop, daemon=True).start()
    return srv


class TestPickWorkspaces(unittest.TestCase):
    def test_compositor_sockets_and_desktop_names_choose_the_backend(self):
        with _tempfile.TemporaryDirectory() as d:
            sway = _os.path.join(d, "sway.sock")
            open(sway, "w").close()
            self.assertEqual(pd.pick_workspaces({"SWAYSOCK": sway}).kind, "sway")
            hdir = _os.path.join(d, "hypr", "sig")
            _os.makedirs(hdir)
            open(_os.path.join(hdir, ".socket.sock"), "w").close()
            self.assertEqual(pd.pick_workspaces({"HYPRLAND_INSTANCE_SIGNATURE": "sig", "XDG_RUNTIME_DIR": d}).kind, "hyprland")
        with patch("plugins.plugin_desktop.shutil.which", side_effect=lambda n: "/usr/bin/gsettings" if n == "gsettings" else None):
            self.assertEqual(pd.pick_workspaces({"XDG_CURRENT_DESKTOP": "ubuntu:GNOME"}).kind, "gnome")

    def test_nothing_to_drive_says_why(self):
        with patch("plugins.plugin_desktop.shutil.which", return_value=None):
            b = pd.pick_workspaces({"WAYLAND_DISPLAY": "wayland-0", "XDG_CURRENT_DESKTOP": "river"})
            self.assertEqual(b.kind, "none")
            with self.assertRaises(pd.WorkspaceError) as ctx:
                b.switch(1)
            self.assertIn("river", str(ctx.exception))
            # A Plasma session whose KWin cannot be reached is not claimed as KDE.
            self.assertEqual(pd.pick_workspaces({"XDG_CURRENT_DESKTOP": "KDE"}).kind, "none")


class TestI3AndSway(unittest.TestCase):
    def test_lists_switches_and_moves_over_the_ipc_socket(self):
        sent = []

        def handle(data):
            self.assertEqual(data[:6], b"i3-ipc")
            n, t = _struct.unpack("<II", data[6:14])
            payload = data[14:14 + n].decode()
            if t == 1:
                reply = [{"num": 3, "name": "3: web", "focused": True}, {"num": 1, "name": "1", "focused": False}]
            else:
                sent.append(payload)
                reply = [{"success": True}]
            body = _json.dumps(reply).encode()
            return b"i3-ipc" + _struct.pack("<II", len(body), t) + body

        with _tempfile.TemporaryDirectory() as d:
            path = _os.path.join(d, "i3.sock")
            srv = _serve_unix(path, handle)
            try:
                b = pd._I3Workspaces(path, "sway")
                self.assertEqual(b.list(), [{"index": 1, "name": "1", "active": False}, {"index": 3, "name": "3: web", "active": True}])
                self.assertEqual(b.current(), 3)
                self.assertEqual(b.add("AI Desktop"), 4)
                b.switch(4)
                b.move_window("17", 4)
                b.move_window("0x2a", 1)
                self.assertEqual(sent, ["workspace number 4", "[con_id=17] move container to workspace number 4",
                                        "[id=42] move container to workspace number 1"])
            finally:
                srv.close()


class TestHyprland(unittest.TestCase):
    def test_reads_json_and_dispatches(self):
        sent = []

        def handle(data):
            req = data.decode()
            if req == "j/workspaces":
                return _json.dumps([{"id": 2, "name": "2"}, {"id": 1, "name": "1"}, {"id": -98, "name": "special"}]).encode()
            if req == "j/activeworkspace":
                return b'{"id": 2}'
            sent.append(req)
            return b"ok"

        with _tempfile.TemporaryDirectory() as d:
            path = _os.path.join(d, "h.sock")
            srv = _serve_unix(path, handle)
            try:
                b = pd._HyprlandWorkspaces(path)
                self.assertEqual([w["index"] for w in b.list()], [1, 2])
                self.assertEqual(b.add(), 3)
                b.switch(3)
                b.move_window("0x55aa", 3)
                self.assertEqual(sent, ["dispatch workspace 3", "dispatch movetoworkspacesilent 3,address:0x55aa"])
                with self.assertRaises(pd.WorkspaceError):
                    b.move_window("55;rm", 3)
            finally:
                srv.close()


class TestKde(unittest.TestCase):
    def test_drives_kwin_over_dbus_with_busctl(self):
        state = {"desktops": [[0, "id-a", "One"], [1, "id-b", "Two"]], "current": "id-a"}
        calls = []

        def fake_run(cmd, timeout=5):
            calls.append(cmd)
            if "get-property" in cmd:
                return _json.dumps({"type": "x", "data": state[cmd[-1]] if cmd[-1] != "count" else len(state["desktops"])})
            if "set-property" in cmd:
                state["current"] = cmd[-1]
                return ""
            if cmd[-4:-2] == ["createDesktop", "us"]:
                state["desktops"].append([int(cmd[-2]), "id-new", cmd[-1]])
                return ""
            return None

        with patch("plugins.plugin_desktop._run", side_effect=fake_run), \
             patch("plugins.plugin_desktop.shutil.which", return_value="/usr/bin/busctl"):
            b = pd._KdeWorkspaces()
            self.assertTrue(b.reachable())
            self.assertEqual(b.list(), [{"index": 0, "name": "One", "active": True}, {"index": 1, "name": "Two", "active": False}])
            b.switch(1)
            self.assertEqual(state["current"], "id-b")
            self.assertEqual(b.current(), 1)
            self.assertEqual(b.add("AI Desktop"), 2)
            self.assertEqual(state["desktops"][2][2], "AI Desktop")
            with self.assertRaises(pd.WorkspaceError):
                b.move_window("0x1", 0)
        self.assertTrue(all(c[0] == "busctl" and "--user" in c for c in calls))


class TestGnomeStillWorks(unittest.TestCase):
    def test_static_workspaces_are_added_and_named_through_gsettings(self):
        state = {"num": "2", "names": "@as []", "dynamic": "false"}

        def fake_run(cmd, timeout=5):
            if cmd[0] != "gsettings":
                return None
            if cmd[1] == "get":
                return {"num-workspaces": state["num"], "workspace-names": state["names"], "dynamic-workspaces": state["dynamic"]}[cmd[3]]
            key = {"num-workspaces": "num", "workspace-names": "names"}[cmd[3]]
            state[key] = cmd[4]
            return ""

        with patch("plugins.plugin_desktop._run", side_effect=fake_run), \
             patch("plugins.plugin_desktop.shutil.which", side_effect=lambda n: "/usr/bin/gsettings" if n == "gsettings" else None):
            b = pd._GnomeWorkspaces()
            self.assertEqual(b.add("AI Desktop"), 2)
            self.assertEqual(state["num"], "3")
            self.assertEqual([w["name"] for w in b.list()], ["Desktop 1", "Desktop 2", "AI Desktop"])
            state["dynamic"] = "true"
            self.assertEqual(b.add(), 2, "with dynamic workspaces the empty last one is used")


class TestPluginUsesAnyDesktop(unittest.TestCase):
    def test_ai_workspace_is_made_on_whatever_backend_is_found(self):
        class Fake:
            kind, label = "kde", "KDE Plasma (KWin)"
            def __init__(self):
                self.log = []
            def current(self):
                return 0
            def add(self, name=None):
                self.log.append(("add", name)); return 4
            def switch(self, i):
                self.log.append(("switch", i))
            def list(self):
                return [{"index": 0, "name": "One", "active": True}, {"index": 4, "name": "AI Desktop", "active": False}]
        plugin = DesktopPlugin()
        plugin._backend = Fake()
        self.assertEqual(plugin.call("init_ai_workspace"), 4)
        self.assertIn("KDE Plasma", plugin.call("focus_ai"))
        plugin.call("focus_user")
        self.assertEqual(plugin._backend.log, [("add", "AI Desktop"), ("switch", 4), ("switch", 0)])
        self.assertEqual(plugin.call("desktop"), {"kind": "kde", "label": "KDE Plasma (KWin)"})
        self.assertTrue(plugin.call("list_workspaces")[1]["is_ai"])


if __name__ == "__main__":
    unittest.main()
