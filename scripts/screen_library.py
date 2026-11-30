"""Run the nudity/sexual-content screen over frames already in the library and frames waiting to be imported.

    python scripts/screen_library.py           # report only
    python scripts/screen_library.py --apply   # remove flagged frames (database rows, image files, pending frames.json entries)

Restart the Frameroom server afterwards so search drops the removed frames.
"""
import json
import pathlib
import sqlite3
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import select_tag as st  # noqa: E402  (loads CLIP, the same screen the tagger uses)
from PIL import Image  # noqa: E402

ROOT = st.ROOT
UPLOADS = ROOT / "data" / "uploads"
apply = "--apply" in sys.argv


def scores(paths):
    out = []
    for i in range(0, len(paths), 64):
        imgs = [Image.open(p).convert("RGB") for p in paths[i : i + 64]]
        emb = st.embed_images(imgs)
        out += [p["nsfw"] for p in st.zero_shot(emb, st.NSFW)]
    return out


# 1) Frames already imported.
db = sqlite3.connect(ROOT / "data" / "frameroom.db")
db.execute("PRAGMA foreign_keys = ON")
rows = db.execute("SELECT s.id, s.src, s.thumb, t.name FROM shots s JOIN titles t ON t.id = s.title_id WHERE s.thumb LIKE '/uploads/%'").fetchall()
lib_scores = scores([UPLOADS / pathlib.Path(r[2]).name for r in rows])
flag_lib = [(r, s) for r, s in zip(rows, lib_scores) if s > st.NSFW_LIMIT]

# 2) Tagged frames not yet imported.
pending = []
for fj in sorted((ROOT / "data" / "frame-work" / "final").glob("*/frames.json")):
    d = json.load(open(fj, encoding="utf-8"))
    for f in d["frames"]:
        if not (UPLOADS / f["file"]).exists():
            pending.append((fj, f))
pend_scores = scores([p.parent / f["thumb"] for p, f in pending]) if pending else []
flag_pend = [(p, f, s) for (p, f), s in zip(pending, pend_scores) if s > st.NSFW_LIMIT]

dist = lambda xs: {t: sum(x > t for x in xs) for t in (0.2, 0.35, 0.5, 0.8)}
st.log(f"library: {len(rows)} frames checked, over-threshold counts {dist(lib_scores)}")
st.log(f"pending: {len(pending)} frames checked, over-threshold counts {dist(pend_scores)}")
by_film = {}
for r, s in flag_lib:
    by_film[r[3]] = by_film.get(r[3], 0) + 1
for p, f, s in flag_pend:
    t = json.load(open(p, encoding="utf-8"))["title"]
    by_film[t] = by_film.get(t, 0) + 1
st.log(f"flagged at > {st.NSFW_LIMIT}: {len(flag_lib)} in library, {len(flag_pend)} pending; by film: {by_film}")

if apply:
    final_dir = ROOT / "data" / "frame-work" / "final"
    frames_index = {}
    for fj in final_dir.glob("*/frames.json"):
        for f in json.load(open(fj, encoding="utf-8"))["frames"]:
            frames_index[f["file"]] = fj
    by_file = {}
    for (sid, src, thumb, _), _s in flag_lib:
        db.execute("DELETE FROM shots WHERE id = ?", (sid,))
        for u in (src, thumb):
            fp = UPLOADS / pathlib.Path(u).name
            if fp.exists():
                fp.unlink()
        # Also drop it from the tagging output, or a later import would bring it back.
        name = pathlib.Path(src).name
        if name in frames_index:
            by_file.setdefault(frames_index[name], set()).add(name)
    db.commit()
    for p, f, _s in flag_pend:
        by_file.setdefault(p, set()).add(f["file"])
    for p, files in by_file.items():
        d = json.load(open(p, encoding="utf-8"))
        for f in d["frames"]:
            if f["file"] in files:
                for name in (f["file"], f["thumb"]):
                    fp = p.parent / name
                    if fp.exists():
                        fp.unlink()
        d["frames"] = [f for f in d["frames"] if f["file"] not in files]
        json.dump(d, open(p, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    st.log(f"removed {len(flag_lib)} library frames and {len(flag_pend)} pending frames")
