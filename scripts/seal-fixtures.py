"""Writes src/lib/seal/__fixtures__/shapes.json from the v3 mockup source (build/mockups-v3/src/parts.py), so the
TypeScript ports of the mark, the case seal (sealring: its edge, its 64 marks, the crack), the pie and the golden-hour dial can be checked against the exact
mockup geometry. Run from anywhere: python app/scripts/seal-fixtures.py"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
SRC = os.path.join(os.path.dirname(APP), "build", "mockups-v3", "src")
sys.path.insert(0, SRC)

from parts import HASH_EDITED, HASH_IN, MARK_SEED, blob_path, dial_svg, nibbles, pie, sealring  # noqa: E402

pie_d = re.search(r'<path d="([^"]+)"', pie(47)).group(1)
dial = [
    [float(m[0]), float(m[1]), float(m[2]), float(m[3]), m[4]]
    for m in re.findall(r'x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)" stroke="([^"]+)"', dial_svg(47))
]
assert len(dial) == 60, len(dial)


def seal_parts(svg):
    """The case seal's edge and its 64 marks (x1 y1 x2 y2 as printed, and whether the mark is pressed yet)."""
    edge = re.search(r'<path d="([^"]+)" fill=', svg).group(1)
    ticks = [
        [m[0], m[1], m[2], m[3], m[4] == "#fff"]
        for m in re.findall(r'<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)" stroke="([^"]+)"', svg)
    ]
    assert len(ticks) == 64, len(ticks)
    return {"edge": edge, "ticks": ticks}


seal41 = seal_parts(sealring(HASH_IN, 260, upto=41))
seal64 = seal_parts(sealring(HASH_IN, 200))
assert seal64["edge"] == blob_path(nibbles(HASH_IN), 45, 1.7)
crack = re.search(r'crack = "([^"]+)"', open(os.path.join(SRC, "parts.py"), encoding="utf-8").read()).group(1)

out = {
    "markPath": blob_path((nibbles(MARK_SEED) * 2)[:32]),
    "edgeIn": blob_path(nibbles(HASH_IN), 45, 1.7),
    "pie47": pie_d,
    "dial47": dial,
    "hashIn": HASH_IN,
    "hashEdited": HASH_EDITED,
    "seal41": seal41,
    "seal64": seal64,
    "crack": crack,
}
dest = os.path.join(APP, "src", "lib", "seal", "__fixtures__", "shapes.json")
with open(dest, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, indent=2)
    f.write("\n")
print(f"wrote {dest}: markPath starts with {out['markPath'][:12]!r}")
