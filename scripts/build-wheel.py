"""Build a PyPI wheel in a fresh staging directory using the project's runtime files."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "package.json").read_text(encoding="utf8"))["version"]
with tempfile.TemporaryDirectory(prefix="reprocast-wheel-") as tmp:
    stage = Path(tmp) / "stage"
    shutil.copytree(root / "packaging/python", stage, ignore=shutil.ignore_patterns("__pycache__"))
    for name in ("README.md", "LICENSE"):
        shutil.copy2(root / name, stage / name)
    (stage / "VERSION").write_text(version, encoding="utf8")
    app = stage / "reprocast/app"
    app.mkdir()
    for pattern in ("package.json", "bin/repro.mjs", "src/*.mjs", "public/*.mjs",
                    "public/styles.css", "public/index.html", "public/logo.svg", "public/sample.webm"):
        for path in root.glob(pattern):
            dest = app / path.relative_to(root)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, dest)
    subprocess.run([sys.executable, "-m", "pip", "wheel", "--no-build-isolation",
                    "--no-deps", "--no-index", "--wheel-dir", str(root / "dist"), "."],
                   cwd=stage, check=True)
