"""Copy generated tables/figures into paper/, build the PDF, and package the Week 5 submission.

  uv run python scripts/package_report.py [--out DIR]

Needs pdflatex and bibtex on PATH (MiKTeX or TeX Live). Produces in DIR (default: repo parent):
  6N4ALK_All-Hail-Qin-Shi-Huang_IS355_Week5/
      6N4ALK_All-Hail-Qin-Shi-Huang_IS355_Week5_Report.pdf
      6N4ALK_All-Hail-Qin-Shi-Huang_IS355_Week5_Report_LaTeX.zip
  6N4ALK_All-Hail-Qin-Shi-Huang_IS355_Week5.zip   (the folder above, zipped)
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAPER = ROOT / "paper"
STEM = "6N4ALK_All-Hail-Qin-Shi-Huang_IS355_Week5"


def sync_assets() -> list[str]:
    """Copy exactly the tables and figures that main.tex uses from results/."""
    tex = (PAPER / "main.tex").read_text(encoding="utf-8")
    used = sorted(set(re.findall(r"\{((?:tables|figures)/[^}]+\.(?:tex|pdf))\}", tex)))
    for rel in used:
        src = ROOT / "results" / rel
        dst = PAPER / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
    return used


def build() -> Path:
    for cmd in (["pdflatex"], ["bibtex"], ["pdflatex"], ["pdflatex"]):
        arg = "main" if cmd[0] == "bibtex" else "main.tex"
        full = cmd + ([] if cmd[0] == "bibtex" else ["-interaction=nonstopmode", "-halt-on-error"]) + [arg]
        subprocess.run(full, cwd=PAPER, check=True, stdout=subprocess.DEVNULL)
    return PAPER / "main.pdf"


def package(out: Path, used: list[str]) -> Path:
    folder = out / STEM
    folder.mkdir(parents=True, exist_ok=True)
    shutil.copy2(PAPER / "main.pdf", folder / f"{STEM}_Report.pdf")
    with zipfile.ZipFile(folder / f"{STEM}_Report_LaTeX.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for name in ("main.tex", "references.bib", "main.bbl"):
            z.write(PAPER / name, name)
        for rel in used:
            z.write(PAPER / rel, rel)
    final = out / f"{STEM}.zip"
    with zipfile.ZipFile(final, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(folder.iterdir()):
            z.write(f, f"{STEM}/{f.name}")
    return final


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT.parent)
    args = ap.parse_args()
    used = sync_assets()
    pdf = build()
    final = package(args.out, used)
    print(f"built {pdf.relative_to(ROOT)}; wrote {final}")


if __name__ == "__main__":
    main()
