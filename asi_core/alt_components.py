"""Alternative-component flags for the Python side (docs/ALT_COMPONENTS.md).

Reads the same switches as the TypeScript getter
(models && skills/core/alt-components.ts), standard library only:

  1. NEUROCLAW_ALT_<NAME>=on|off   (also 1/0, true/false, yes/no)
  2. NEUROCLAW_ALT_ALL=on|off
  3. config/alt-components.json ("enabled"), found by NEUROCLAW_ALT_CONFIG or
     by walking up from this file
  4. off

Every flag is off by default. A missing or broken config file means off; it
never raises. No Python code path is switched by a flag yet: the working
alternatives live in the TypeScript runtime. This lets Python tools and tests
see the same settings.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Dict, Optional

ALT_FLAGS = (
    "MINP_SAMPLING", "SINK_WINDOW_KV", "DYNAMIC_MOE_ROUTING", "LUT_SILU", "TERNARY_WEIGHTS",
    "SPARSEMAX", "DFA", "LION", "SIMHASH_RETRIEVAL",
    "DYT_NORM", "LINEAR_ATTENTION", "ALIBI_POSITIONS", "MATMUL_FREE", "VSA_EMBEDDING",
)

_ON = {"1", "on", "true", "yes"}
_OFF = {"0", "off", "false", "no", ""}


def _switch(value: Optional[str]) -> Optional[bool]:
    if value is None:
        return None
    v = value.strip().lower()
    if v in _ON:
        return True
    if v in _OFF:
        return False
    return None


def _config_file() -> Optional[Path]:
    env = os.environ.get("NEUROCLAW_ALT_CONFIG")
    if env:
        p = Path(env)
        return p if p.is_file() else None
    here = Path(__file__).resolve().parent
    for d in [here, *here.parents]:
        f = d / "config" / "alt-components.json"
        if f.is_file():
            return f
    return None


def _flags() -> Dict[str, dict]:
    f = _config_file()
    if not f:
        return {}
    try:
        data = json.loads(f.read_text(encoding="utf-8"))
        flags = data.get("flags") if isinstance(data, dict) else None
        return flags if isinstance(flags, dict) else {}
    except (OSError, ValueError):
        return {}


def alt_on(flag: str) -> bool:
    """Is the alternative for `flag` turned on?"""
    if flag not in ALT_FLAGS:
        raise KeyError(f"unknown alternative-component flag: {flag}")
    own = _switch(os.environ.get(f"NEUROCLAW_ALT_{flag}"))
    if own is not None:
        return own
    everything = _switch(os.environ.get("NEUROCLAW_ALT_ALL"))
    if everything is not None:
        return everything
    return _flags().get(flag, {}).get("enabled") is True


def alt_param(flag: str, name: str, fallback: float) -> float:
    """A numeric parameter: NEUROCLAW_ALT_<FLAG>_<PARAM> (camelCase -> SNAKE), then the config, then `fallback`."""
    env_name = "".join("_" + c if c.isupper() else c for c in name).upper().lstrip("_")
    raw = os.environ.get(f"NEUROCLAW_ALT_{flag}_{env_name}")
    if raw is not None and raw.strip():
        try:
            return float(raw)
        except ValueError:
            pass
    v = _flags().get(flag, {}).get("params", {}).get(name)
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else fallback
