"""Writes src/lib/seal/__fixtures__/shapes.json from the v3 mockup source (build/mockups-v3/src/parts.py), so the
TypeScript ports of the mark, the case-seal edge, the pie and the golden-hour dial can be checked against the exact
mockup geometry. Run from anywhere: python app/scripts/seal-fixtures.py"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
SRC = os.path.join(os.path.dirname(APP), "build", "mockups-v3", "src")
sys.path.insert(0, SRC)

from parts import HASH_EDITED, HASH_IN, MARK_SEED, blob_path, dial_svg, nibbles, pie  # noqa: E402

pie_d = re.search(r'<path d="([^"]+)"', pie(47)).group(1)
dial = [
    [float(m[0]), float(m[1]), float(m[2]), float(m[3]), m[4]]
    for m in re.findall(r'x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)" stroke="([^"]+)"', dial_svg(47))
]
assert len(dial) == 60, len(dial)

out = {
    "markPath": blob_path((nibbles(MARK_SEED) * 2)[:32]),
    "edgeIn": blob_path(nibbles(HASH_IN), 45, 1.7),
    "pie47": pie_d,
    "dial47": dial,
    "hashIn": HASH_IN,
    "hashEdited": HASH_EDITED,
}
dest = os.path.join(APP, "src", "lib", "seal", "__fixtures__", "shapes.json")
with open(dest, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, indent=2)
    f.write("\n")
print(f"wrote {dest}: markPath starts with {out['markPath'][:12]!r}")
