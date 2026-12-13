"""Launcher for the bundled Reprocast Node.js application."""

import os
from pathlib import Path
import shutil
import subprocess
import sys


def main():
    node = shutil.which("node")
    if not node:
        print("Reprocast needs Node.js 22.13 or later on PATH.", file=sys.stderr)
        return 1
    app = Path(__file__).resolve().parent / "app" / "bin" / "repro.mjs"
    args = [node, str(app), *sys.argv[1:]]
    if os.name != "nt":
        os.execv(node, args)
    # Windows exec spawns asynchronously. Wait so stdio clients track the server.
    child = subprocess.Popen(args)
    try:
        return child.wait()
    except KeyboardInterrupt:
        return child.wait()


if __name__ == "__main__":
    sys.exit(main())
