"""Bump the build number for a new release.

Updates the build marker in every versioned file and BUILD in sw.js, so the
installed app downloads the new version as one consistent set.
Run from anywhere:  python tools/bump-build.py
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
MARKED = ["index.html", "style.css", "engine.js", "game.js"]

sw = ROOT / "sw.js"
text = sw.read_text(encoding="utf-8")
old = int(re.search(r"const BUILD = (\d+);", text).group(1))
new = old + 1
sw.write_text(text.replace(f"const BUILD = {old};", f"const BUILD = {new};"), encoding="utf-8")

for name in MARKED:
    path = ROOT / name
    content = path.read_text(encoding="utf-8")
    updated, count = re.subn(r"stackfall-build-\d+", f"stackfall-build-{new}", content)
    if count != 1:
        raise SystemExit(f"{name}: expected 1 build marker, found {count}")
    path.write_text(updated, encoding="utf-8")

print(f"Build {old} -> {new}")
