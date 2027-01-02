"""Detect what this machine can hold, without needing torch or root."""
from __future__ import annotations
import json, os, platform, re, shutil, subprocess, sys
from dataclasses import dataclass, asdict, field

MB = 1024 * 1024


@dataclass
class Hardware:
    os: str
    arch: str
    cores: int
    ram_total_mb: int
    ram_available_mb: int
    gpu_name: str | None = None
    gpu_vram_mb: int = 0
    unified_memory: bool = False   # Apple silicon: GPU shares RAM
    mobile: bool = False
    simd: list = field(default_factory=list)
    notes: list = field(default_factory=list)

    @property
    def accelerated(self) -> bool:
        return self.gpu_vram_mb > 0 or self.unified_memory

    def usable_mb(self) -> int:
        """Memory we are willing to give the model, leaving room for the OS,
        activations and the app itself."""
        if self.gpu_vram_mb > 0 and not self.unified_memory:
            return int(self.gpu_vram_mb * 0.85)
        frac = 0.40 if self.mobile else 0.60
        return int(self.ram_available_mb * frac)

    def to_dict(self):
        d = asdict(self)
        d["usable_mb"] = self.usable_mb()
        return d


def _meminfo():
    total = avail = 0
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                k, _, v = line.partition(":")
                if k == "MemTotal":
                    total = int(v.split()[0]) // 1024
                elif k == "MemAvailable":
                    avail = int(v.split()[0]) // 1024
    except OSError:
        pass
    return total, avail


def _sysctl(name):
    try:
        return subprocess.run(["sysctl", "-n", name], capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception:
        return ""


def _windows_mem():
    try:
        import ctypes

        class MS(ctypes.Structure):
            _fields_ = [("l", ctypes.c_ulong), ("load", ctypes.c_ulong), ("tot", ctypes.c_ulonglong),
                        ("av", ctypes.c_ulonglong), ("a", ctypes.c_ulonglong), ("b", ctypes.c_ulonglong),
                        ("c", ctypes.c_ulonglong), ("d", ctypes.c_ulonglong), ("e", ctypes.c_ulonglong)]
        s = MS(); s.l = ctypes.sizeof(MS)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s))
        return s.tot // MB, s.av // MB
    except Exception:
        return 0, 0


def _simd():
    flags = set()
    try:
        with open("/proc/cpuinfo") as f:
            txt = f.read().lower()
        for key in ("avx512f", "avx2", "avx", "neon", "asimd", "sve", "fma"):
            if key in txt.split():
                flags.add("neon" if key == "asimd" else key)
    except OSError:
        pass
    if platform.machine().lower() in ("arm64", "aarch64"):
        flags.add("neon")
    return sorted(flags)


def _gpu_switch():
    """The gpu switch of the one hardware setting (models && skills/core/hardware-flags.ts): "off", "amd", "intel",
    a card's number, or None for automatic. NEUROCLAW_HARDWARE="gpu=off" wins over the app's Settings."""
    value = None
    for part in re.split(r"[,\s]+", os.environ.get("NEUROCLAW_HARDWARE", "")):
        key, _, v = ("gpu", "=", "amd") if part.lower() == "amd" else part.partition("=")  # "amd" alone: CPU and GPU in one
        if key.lower() == "gpu" and v:
            value = v
    if value is None:
        root = os.environ.get("CORONA_DATA_DIR") or os.path.join(os.path.expanduser("~"), ".neuroclaw")
        file = os.environ.get("NEUROCLAW_SETTINGS_FILE") or os.path.join(root, "config", "settings.json")
        try:
            with open(file, encoding="utf-8") as f:
                value = json.load(f)["hardware"]["gpu"]
        except (OSError, ValueError, KeyError, TypeError):
            return None
    value = str(value).strip().lower()
    if value in ("off", "no", "none", "false"):
        return "off"
    if value in ("amd", "intel"):
        return value
    return int(value) if re.fullmatch(r"[0-9]+", value) else None


def _nvidia(switch=None):
    """Name and free memory of the card with the most free memory, or of card number `switch`."""
    if switch == "off" or not shutil.which("nvidia-smi"):
        return None, 0
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.free", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=10).stdout.strip().splitlines()
        best = None
        if isinstance(switch, int):
            out = out[switch:switch + 1]
        for line in out:
            name, _, free = line.rpartition(",")
            free = int(free.strip())
            if best is None or free > best[1]:
                best = (name.strip(), free)
        return best if best else (None, 0)
    except Exception:
        return None, 0


def _amd(sys_dir="/sys/class/drm"):
    """Name, free memory in MB and a note for the AMD card with the most free memory, from the amdgpu driver's own files.
    Free memory is 0 when the graphics share normal memory with the processor, or when the driver does not say."""
    return _vendor_cards("0x1002", "AMD graphics", sys_dir)


def _intel(sys_dir="/sys/class/drm"):
    """The same for an Intel card (i915/xe). Those drivers give no memory-use file, so a separate card's memory is
    unknown and planning falls back to normal memory; built-in graphics share it anyway."""
    return _vendor_cards("0x8086", "Intel graphics", sys_dir)


def _vendor_cards(vendor_id, label, sys_dir):
    def read(file):
        with open(file, encoding="utf-8") as f:
            return f.read().strip()
    best = None
    try:
        cards = sorted(n for n in os.listdir(sys_dir) if re.fullmatch(r"card[0-9]+", n))
    except OSError:
        cards = []
    for card in cards:
        d = os.path.join(sys_dir, card, "device")
        try:
            if read(os.path.join(d, "vendor")) != vendor_id:
                continue
            name = f"{label} ({read(os.path.join(d, 'device'))})"
        except OSError:
            continue
        free, separate = 0, False
        try:
            with open(os.path.join(d, "gpu_metrics"), "rb") as f:
                separate = f.read(3)[2:] == b"\x01"  # the format byte: 1 for a separate card, 2 and 3 for built-in graphics
            if separate:
                free = (int(read(os.path.join(d, "mem_info_vram_total"))) - int(read(os.path.join(d, "mem_info_vram_used")))) // MB
        except (OSError, ValueError):
            pass
        note = None if free > 0 else f"{label}: planning for normal memory (shared with the processor, or its own memory is unknown)"
        if best is None or free > best[1]:
            best = (name, max(free, 0), note)
    return best or (None, 0, f"no {label.split()[0]} card found")


def detect_hardware() -> Hardware:
    """Environment overrides (for tests and for forcing a tier on purpose):
    NEUROCLAW_MEM_MB = pretend usable-memory pool, NEUROCLAW_GPU_VRAM_MB.
    NEUROCLAW_HARDWARE="gpu=off" (or "amd", or a card number) says which GPU to plan for."""
    system = platform.system()
    arch = platform.machine().lower()
    notes = []
    if system == "Windows":
        total, avail = _windows_mem()
    elif system == "Darwin":
        total = int(_sysctl("hw.memsize") or 0) // MB
        avail = total * 6 // 10
        notes.append("macOS: available RAM estimated as 60% of total")
    else:
        total, avail = _meminfo()
    mobile = "ANDROID_ROOT" in os.environ or "ANDROID_DATA" in os.environ or hasattr(sys, "getandroidapilevel")
    unified = system == "Darwin" and arch in ("arm64", "aarch64")
    switch = _gpu_switch()
    if switch in ("amd", "intel"):
        gpu, vram, note = _amd() if switch == "amd" else _intel()
        if note:
            notes.append(note)
    else:
        gpu, vram = _nvidia(switch)
    if switch == "off":
        notes.append("GPU left out by the hardware switch gpu=off")
    elif isinstance(switch, int) and not gpu:
        notes.append(f"no NVIDIA card number {switch}")
    if unified:
        gpu = gpu or "Apple silicon GPU (unified memory)"
    hw = Hardware(os=system, arch=arch, cores=os.cpu_count() or 1, ram_total_mb=total,
                  ram_available_mb=avail, gpu_name=gpu, gpu_vram_mb=vram,
                  unified_memory=unified, mobile=mobile, simd=_simd(), notes=notes)
    env_vram = os.environ.get("NEUROCLAW_GPU_VRAM_MB")
    if env_vram:
        hw.gpu_vram_mb, hw.gpu_name = int(env_vram), hw.gpu_name or "override"
        hw.notes.append("GPU VRAM overridden by NEUROCLAW_GPU_VRAM_MB")
    env_mem = os.environ.get("NEUROCLAW_MEM_MB")
    if env_mem:
        hw.ram_available_mb = int(int(env_mem) / (0.40 if mobile else 0.60)) if hw.gpu_vram_mb == 0 else hw.ram_available_mb
        hw.notes.append("memory overridden by NEUROCLAW_MEM_MB")
    if hw.ram_total_mb == 0:
        hw.notes.append("could not read RAM size; assuming 2048 MB")
        hw.ram_total_mb = hw.ram_available_mb = 2048
    return hw
