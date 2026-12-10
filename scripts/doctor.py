"""Print the version of every tool the project needs and flag what is missing."""

import re
import shutil
import subprocess
import sys
from dataclasses import dataclass


@dataclass(frozen=True)
class Tool:
    name: str
    command: tuple[str, ...]
    minimum: tuple[int, ...]
    fallback: tuple[str, ...] | None = None


CHAIN = ("uv", "run", "--package", "catchain-chain")

TOOLS = (
    Tool("python", ("python", "--version"), (3, 12)),
    Tool("uv", ("uv", "--version"), (0, 5)),
    Tool("node", ("node", "--version"), (20, 9)),
    Tool("pnpm", ("pnpm", "--version"), (9,)),
    Tool("git", ("git", "--version"), (2,)),
    Tool("anvil", ("anvil", "--version"), (0,)),
    Tool(
        "docker",
        ("docker", "--version"),
        (20,),
        ("wsl", "docker", "--version") if sys.platform == "win32" else None,
    ),
    Tool("ape", (*CHAIN, "ape", "--version"), (0, 8)),
    Tool("vyper", (*CHAIN, "vyper", "--version"), (0, 4)),
)


def _run_probe(command: tuple[str, ...]) -> str | None:
    if shutil.which(command[0]) is None:
        return None
    try:
        out = subprocess.run(command, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if out.returncode != 0:
        return None
    match = re.search(r"\d+(?:\.\d+)+", out.stdout + out.stderr)
    return match.group(0) if match else None


def probe(tool: Tool) -> str | None:
    version = _run_probe(tool.command)
    if version is None and tool.fallback is not None:
        version = _run_probe(tool.fallback)
    return version


def main() -> int:
    missing = []
    for tool in TOOLS:
        version = probe(tool)
        if version is None:
            status, shown = "MISSING", "-"
        elif tuple(int(p) for p in version.split(".")[: len(tool.minimum)]) < tool.minimum:
            status, shown = "TOO OLD", version
        else:
            status, shown = "OK", version
        min_text = ".".join(map(str, tool.minimum)) + "+"
        print(f"{tool.name:<7} {shown:<12} need {min_text:<7} {status}")
        if status != "OK":
            missing.append(tool.name)
    if missing:
        print(f"\nFix before continuing: {', '.join(missing)}")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
