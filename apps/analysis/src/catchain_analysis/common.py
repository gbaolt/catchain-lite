"""Shared paths and deterministic file writers for the analysis pipeline."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

ANALYSIS_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = ANALYSIS_DIR.parents[1]
DATA_DIR = ANALYSIS_DIR / "data"
PARAMS_DIR = REPO_ROOT / "packages" / "params"
SCENARIOS_DIR = PARAMS_DIR / "scenarios"
RESULTS_RAW_DIR = REPO_ROOT / "results" / "raw"

WORKBOOK_PATH = DATA_DIR / "Data used for simulation.xlsx"
WORKBOOK_SHA256 = "dc5d26662e8df8e0bb4bec615620ac689b8cc3b062de08ad910f9fb139284bc2"
WORKBOOK_COMMIT = "5bc457c03f2a9844ea2dec29c0b0d7e875078219"
DATASET_LABEL = "Data used for simulation.xlsx@5bc457c"

EMISSIONS_CSV = DATA_DIR / "emissions_nyc.csv"
DATA_ISSUES_MD = ANALYSIS_DIR / "data_issues.md"
WEIGHTS_SI_CSV = DATA_DIR / "weights_si.csv"
WEIGHTS_JSON = PARAMS_DIR / "weights.json"
SEEDS_JSON = PARAMS_DIR / "seeds.json"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(path: Path, obj: Any) -> Path:
    """Write JSON with sorted keys, 2-space indent, LF endings and a trailing newline."""
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, sort_keys=True, indent=2, allow_nan=False) + "\n"
    path.write_bytes(text.encode("utf-8"))
    return path


def write_text(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    if not text.endswith("\n"):
        text += "\n"
    path.write_bytes(text.encode("utf-8"))
    return path


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))
