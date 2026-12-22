"""Turn a client's wedding footage into Frameroom frames, keeping only the great shots of six types:
Couple (kept the most), Bride & Groom, Bride Solo, Bride Details, Groom Solo and Groom Details.
Everything else (guests, crowds, dancing, speeches, venue, decor, cards and signs, food, soft or
badly exposed frames, photos of prints) is discarded.

    python scripts/import_wedding.py "H:\\2025\\Bride & Groom"
    python scripts/import_wedding.py "H:\\2025\\Bride & Groom" --events Baarat --clips-per-camera 80   # quick test
    python scripts/import_wedding.py "D:\\Exports\\Bride & Groom Wedding Highlight.mp4"                     # a finished film
    node scripts/import-frames.js --dir data/wedding-work/final                                       # then import

Reads <client>/<event>/<camera>/*.MP4 (any event and camera folders that exist; Audio is skipped) and
JPG stills. Sony clips whose XML sidecar says S-Log3 get the S-Log3 -> Rec.709 LUT. Drone clips do not.
If <client>/faces/bride.jpg and groom.jpg exist, faces are matched to them, which makes Bride/Groom
Solo reliable; without them it falls back to CLIP guesses and says so.
The footage is only read, never changed. Work files go to data/wedding-work/ (not in git).
"""
import argparse
import concurrent.futures as cf
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import select_tag as st  # noqa: E402  (CLIP, BLIP-2, auto_tags, safety screen)
import cv2  # noqa: E402
import numpy as np  # noqa: E402
import torch  # noqa: E402
from PIL import Image  # noqa: E402

ROOT = st.ROOT
WORK = ROOT / "data" / "wedding-work"
LUT_DIR = pathlib.Path(r"C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\LUT")
LUT_SOURCE = next(LUT_DIR.rglob("Sony S-Log3 to Rec.709 LUT.cube"), LUT_DIR / "Sony S-Log3 to Rec.709 LUT.cube")
VIDEO_EXT = {".mp4", ".mov", ".mxf"}
PHOTO_EXT = {".jpg", ".jpeg"}
SKIP_DIRS = {"audio", "faces", "pipeline_output", "proxies", "proxy"}
CAPS = {"Couple": 60, "Bride & Groom": 25, "Bride Solo": 20, "Bride Details": 15, "Groom Solo": 15, "Groom Details": 12}
MIN_QUALITY = 0.55  # CLIP "beautiful cinematic wedding photo" vs "snapshot" score a frame must reach
MIN_SHARP = 80      # Laplacian variance at 480 px wide; below this a frame reads as soft
log = st.log


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


# ------------------------------------------------------------------ discovery
def discover(client, events_filter):
    events = []
    for ev in sorted(p for p in client.iterdir() if p.is_dir() and p.name.lower() not in SKIP_DIRS):
        if events_filter and ev.name.lower() not in events_filter:
            continue
        cams = {}
        photos = [p for p in ev.iterdir() if p.is_file() and p.suffix.lower() in PHOTO_EXT]
        if photos:
            cams["Photos"] = {"videos": [], "photos": sorted(photos)}
        for cam in sorted(p for p in ev.iterdir() if p.is_dir() and p.name.lower() not in SKIP_DIRS):
            files = [p for p in cam.iterdir() if p.is_file()]
            vids = sorted(p for p in files if p.suffix.lower() in VIDEO_EXT)
            pics = sorted(p for p in files if p.suffix.lower() in PHOTO_EXT)
            if vids or pics:
                cams[cam.name] = {"videos": vids, "photos": pics}
        if cams:
            events.append((ev.name, cams))
    return events


def is_slog3(clip):
    for side in (clip.with_name(clip.stem + "M01.XML"), clip.with_suffix(".XML")):
        if side.exists():
            try:
                return "s-log3" in side.read_text(encoding="utf-8", errors="ignore").lower()
            except OSError:
                return False
    return False


def duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)], capture_output=True, text=True)
    try:
        return float(json.loads(out.stdout)["format"]["duration"])
    except Exception:
        return 0.0


def grab(clip, t, out, lut):
    if out.exists():
        return True
    # Video is Rec.709 at 16-235, JPEG is BT.601 at 0-255: without the conversion blacks turn grey and colours shift.
    src = "" if lut else ":in_color_matrix=bt709"
    vf = ("lut3d=slog3.cube," if lut else "") + f"scale='min(1920,iw)':-2{src}:out_color_matrix=bt601:out_range=pc,format=yuvj420p"
    r = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", str(clip), "-frames:v", "1", "-vf", vf, "-q:v", "2", "-y", str(out)],
        capture_output=True, cwd=WORK,  # lut3d reads slog3.cube from the work folder (no spaces in the path)
    )
    return r.returncode == 0 and out.exists()


def trim_bars(path):
    """Crop black cinema bars baked into the film (equal on both sides, up to a fifth of the frame)."""
    im = Image.open(path).convert("RGB")
    g = np.asarray(im.convert("L"))

    def bar(lines):
        for n, line in enumerate(lines):
            if np.percentile(line, 99) > 12:
                return n
        return len(lines)

    h, w = g.shape
    y, x = min(bar(g), bar(g[::-1])), min(bar(g.T), bar(g.T[::-1]))
    y = y + 3 if h * 0.02 < y < h * 0.2 else 0  # 3 px more clears the soft edge
    x = x + 3 if w * 0.02 < x < w * 0.2 else 0
    if x or y:
        im = im.crop((x, y, w - x, h - y))
        im.save(path, quality=95)
    return bool(x or y)


def spread(items, n):
    """n items evenly spread across the whole list (all of them when n is 0), so a test sees the whole day."""
    if not n or len(items) <= n:
        return items
    return [items[round(k * (len(items) - 1) / (n - 1))] for k in range(n)] if n > 1 else items[:1]


def extract(event, cams, per_clip, clip_limit):
    cdir = WORK / "candidates" / slug(event)
    cdir.mkdir(parents=True, exist_ok=True)
    jobs, records = [], []
    for cam, files in cams.items():
        vids = spread(files["videos"], clip_limit)
        for clip in vids:
            dur = duration(clip)
            if dur < 1:
                continue
            n = int(min(per_clip, max(1, dur // 6)))
            lut = cam.lower() != "drone" and is_slog3(clip)
            for k in range(n):
                t = dur * (k + 0.5) / n
                out = cdir / f"{slug(cam)}__{clip.stem}__{t:07.2f}.jpg"
                jobs.append((clip, t, out, lut))
                records.append({"file": out.name, "camera": cam, "source": str(clip), "seconds": round(t, 2), "slog3": lut, "created": os.path.getctime(clip)})
        for pic in spread(files["photos"], clip_limit):
            out = cdir / f"{slug(cam)}__{pic.stem}.jpg"
            if not out.exists():
                im = Image.open(pic).convert("RGB")
                if im.width > 1920:
                    im = im.resize((1920, round(im.height * 1920 / im.width)), Image.LANCZOS)
                im.save(out, quality=92)
            records.append({"file": out.name, "camera": cam, "source": str(pic), "seconds": 0, "slog3": False, "created": os.path.getctime(pic)})
    log(f"{event}: {sum(len(c['videos']) for c in cams.values())} clips, {len(jobs)} frames to pull, cameras: {', '.join(cams)}")
    with cf.ThreadPoolExecutor(6) as ex:
        ok = list(ex.map(lambda j: grab(*j), jobs))
    log(f"{event}: pulled {sum(ok)}/{len(jobs)} frames")
    return [r for r in records if (cdir / r["file"]).exists()], cdir


# ------------------------------------------------------------------ faces
_fa = None


def face_app():
    global _fa
    if _fa is None:
        from insightface.app import FaceAnalysis

        _fa = FaceAnalysis(name="buffalo_l", providers=["CUDAExecutionProvider", "CPUExecutionProvider"])
        _fa.prepare(ctx_id=0, det_size=(640, 640))
    return _fa


def face_list(rgb):
    h, w = rgb.shape[:2]
    scale = 1280 / w if w > 1280 else 1.0
    img = cv2.resize(rgb, (int(w * scale), int(h * scale))) if scale != 1 else rgb
    out = []
    for f in face_app().get(cv2.cvtColor(img, cv2.COLOR_RGB2BGR)):
        x1, y1, x2, y2 = f.bbox / scale
        out.append({"h": (y2 - y1) / h, "cx": ((x1 + x2) / 2) / w, "emb": f.normed_embedding, "sex": getattr(f, "sex", None)})
    return out


FACES = {}  # candidate file -> face_list(), so a frame's faces are found once


def reference(path):
    if not path.exists():
        return None
    fs = face_list(np.asarray(Image.open(path).convert("RGB")))
    return max(fs, key=lambda f: f["h"])["emb"] if fs else None


# ------------------------------------------------------------------ classification
DETAIL = {
    "bride": ["a close-up of bridal jewelry, necklace or earrings", "a close-up of a bride's hands with henna and bangles",
              "a close-up of bridal lehenga or dupatta embroidery", "a close-up of bridal heels or shoes",
              "a close-up of a bridal maang tikka or nose ring", "a close-up of a bride's makeup or eyes"],
    "groom": ["a close-up of a groom's sherwani buttons or embroidery", "a close-up of a groom's turban, safa or sehra",
              "a close-up of a groom's shoes or khussa", "a close-up of a groom's watch or cufflinks",
              "a close-up of a groom's hands fastening his outfit"],
    "couple": ["a close-up of a bride's and groom's hands together", "a bride's hand with henna resting on the groom's shoulder or chest",
               "a close-up of a couple holding hands", "a close-up of the bride and groom's outfits side by side"],
    "other": ["a tabla, drum or musical instrument", "a microphone or DJ equipment", "a wedding invitation card", "a sign or printed text", "flowers and decor at a venue", "a table setting or food",
              "an empty room or floor", "a gift box or bag", "a wedding ring box", "people at a wedding", "a wide shot of a venue",
              "a wide shot of a stage with flower decor", "a person standing far away in a large room", "a woman's face"],
}
PRINT = {"print": ["a printed photograph on an easel or a poster", "a framed picture or a screen showing a photo",
                   "a photo displayed on a TV screen or projector at a venue", "a slideshow of pre-wedding photos",
                   "a life-size printed cutout or magazine-cover photo board"],
         "real": ["a real photo of people", "a candid photo of a bride and groom", "a photo of people at a wedding venue",
                  "a close-up photo of a person", "a photo of a bride and groom posing outdoors"]}  # as many prompts as "print", or the bigger side wins by count
COUPLE_MODE = {
    "couple": ["a romantic couple portrait, bride and groom embracing", "bride and groom posing close together for a portrait", "a couple walking hand in hand"],
    "event": ["bride and groom during a wedding ceremony ritual", "bride and groom on a stage with guests around", "bride and groom entering a hall with family"],
}
FALLBACK = {
    "bride": ["a bride in a wedding dress or lehenga, alone"],
    "groom": ["a groom in a sherwani or suit, alone"],
    "couple": ["a bride and groom together"],
    "guests": ["wedding guests", "people dancing at a party", "family members talking", "people sitting at tables", "a person giving a speech"],
    "empty": ["an empty venue room", "food on a table", "an empty stage"],
}
AESTHETIC = {"good": ["a beautiful cinematic wedding photo"], "bad": ["a blurry, badly framed snapshot"]}
MATCH = 0.38      # cosine similarity for a face to count as the bride or groom
PROMINENT = 0.07  # face height (fraction of frame) to count as a main subject


LIGHT = {
    "good": ["a photo with beautiful soft flattering light on the subject", "a well-lit professional portrait",
             "golden hour backlight", "soft natural window light"],
    "bad": ["a photo with an ugly magenta or purple color cast from stage lights", "a murky underexposed photo",
            "a hazy washed-out photo with flat light", "harsh colored club lighting with smoke"],
}
BAD_LIGHT = {}  # candidate file -> why its lighting was rejected


def bad_light(rgb, clip_good):
    """Why a frame's lighting is poor, or None. Limits were set on frames sorted by eye. The colour cast is read
    from the brightest fifth of the frame, which should be near neutral, so purple outfits don't count as a cast."""
    small = cv2.resize(rgb, (320, 180), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    small = small * (219 / 255) + 16 / 255  # the limits below were set on frames at video levels (16-235)
    lab = cv2.cvtColor(small, cv2.COLOR_RGB2LAB).reshape(-1, 3)
    p5, p80, p95 = np.percentile(lab[:, 0], [5, 80, 95])
    hi = lab[lab[:, 0] >= p80]
    tint = float(np.hypot(hi[:, 1], hi[:, 2]).mean())
    if tint > 10 and hi[:, 2].mean() < 3:  # magenta, blue or cyan; warm light (positive b) is fine
        return "colour cast"
    if p95 < 60 and p95 - p5 < 45:         # nothing bright and little contrast; moody frames with a lit subject pass
        return "murky"
    if clip_good < 0.05 and tint > 4:
        return "club light"
    return None


def classify(imgs, recs, refs):
    emb = st.embed_images(imgs)
    z = {k: st.zero_shot(emb, v) for k, v in {"detail": DETAIL, "print": PRINT, "mode": COUPLE_MODE, "fb": FALLBACK, "aes": AESTHETIC, "light": LIGHT}.items()}
    unsafe = st.nsfw_flags(emb)
    bride, groom = refs
    out = []
    for i, im in enumerate(imgs):
        rgb = np.asarray(im)
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        small = cv2.resize(gray, (480, int(480 * gray.shape[0] / gray.shape[1]))).astype(np.float32) / 255
        mean, std = float(small.mean()), float(small.std())
        sharp = float(cv2.Laplacian((small * 255).astype(np.uint8), cv2.CV_64F).var())
        cats = []
        if unsafe[i] or not (0.07 < mean < 0.98) or std < 0.047:  # too dark or too bright to be a great shot
            out.append(None)
            continue
        if recs[i]["file"] not in FACES:
            FACES[recs[i]["file"]] = face_list(rgb)
        faces = [f for f in FACES[recs[i]["file"]] if f["h"] >= 0.035]
        main = [f for f in faces if f["h"] >= PROMINENT]
        who = []
        for f in main:
            sb = float(f["emb"] @ bride) if bride is not None else -1
            sg = float(f["emb"] @ groom) if groom is not None else -1
            who.append("bride" if sb >= MATCH and sb >= sg else "groom" if sg >= MATCH else "other")
        has_b, has_g, others = "bride" in who, "groom" in who, who.count("other")

        quality = z["aes"][i]["good"]
        if quality < MIN_QUALITY or sharp < MIN_SHARP or z["print"][i]["print"] > 0.6:
            out.append(None)
            continue
        d = z["detail"][i]
        top = max(d, key=d.get)
        if not faces and top != "other" and d[top] > 0.55:
            cats.append({"bride": "Bride Details", "groom": "Groom Details", "couple": "Couple"}[top])
        if bride is not None or groom is not None:
            fb = z["fb"][i]
            # one of them matched but CLIP sees the pair (the other turned away, e.g. over-the-shoulder): a two-shot
            pair_seen = (has_b or has_g) and others == 0 and fb["couple"] > max(fb["bride"], fb["groom"]) and fb["couple"] > 0.4
            small_others = len(faces) - len(main)  # background faces too small to be subjects
            if (has_b and has_g) or pair_seen:
                if others == 0 and (small_others <= 1 or z["mode"][i]["couple"] > 0.5):
                    cats.append("Couple")         # just the two of them
                elif others == 0:
                    cats.append("Bride & Groom")  # the two of them as the subject, guests only small in the background
            elif has_b and others == 0 and small_others == 0:
                cats.append("Bride Solo")
            elif has_g and others == 0 and small_others == 0:
                cats.append("Groom Solo")
        if bride is None and groom is None and main:  # CLIP guess only when there are no face references
            fb = z["fb"][i]
            top = max(fb, key=fb.get)
            if fb[top] > 0.55 and len(main) <= 2:
                if top == "bride":
                    cats.append("Bride Solo")
                elif top == "groom":
                    cats.append("Groom Solo")
                elif top == "couple":
                    cats.append("Couple" if z["mode"][i]["couple"] > 0.5 else "Bride & Groom")
        cats = list(dict.fromkeys(cats))
        if not cats:
            out.append(None)
            continue
        why = bad_light(rgb, z["light"][i]["good"])
        if why:
            BAD_LIGHT[recs[i]["file"]] = why
            out.append(None)
            continue
        face = max((f["h"] for f in main), default=0)  # bigger, clearer faces rank higher for people shots
        out.append({"cats": cats, "score": quality + 0.1 * np.tanh((np.log1p(sharp) - 4.5) / 2) + 0.3 * min(face, 0.4),
                    "emb": emb[i], "mean": mean, "std": std})
    return out


def free_gpu():
    """Unload CLIP and the face model so BLIP-2 fits in VRAM (all three together overflow 24 GB and crawl)."""
    global _fa
    _fa = None
    st._clip = None
    import gc
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def select(results):
    """Best frames per category, skipping near-duplicates, within each category's cap."""
    chosen = []
    for cat, cap in CAPS.items():
        pool = sorted((i for i, r in enumerate(results) if r and cat in r["cats"]), key=lambda i: -results[i]["score"])
        picked = []
        for i in pool:
            if len(picked) >= cap:
                break
            if i in chosen or all(float(results[i]["emb"] @ results[j]["emb"]) < 0.9 for j in picked + chosen):
                if i not in chosen:
                    picked.append(i)
        chosen += picked
    return sorted(chosen)


# ------------------------------------------------------------------ highlight videos
def detect_cuts(video, threshold=0.28):
    """Cut times in an edited film, from ffmpeg's scene-change score on a small decode."""
    r = subprocess.run(
        ["ffmpeg", "-hide_banner", "-hwaccel", "cuda", "-i", str(video), "-an", "-vf",
         f"scale=480:-2,select='gt(scene,{threshold})',showinfo", "-f", "null", "-"],
        capture_output=True, text=True, errors="replace")
    return sorted(float(m) for m in re.findall(r"pts_time:([0-9.]+)", r.stderr))


def extract_highlight(video, name):
    """Two candidate frames from every shot of a finished highlight (already graded: no LUT)."""
    cdir = WORK / "candidates" / slug(name)
    cdir.mkdir(parents=True, exist_ok=True)
    dur = duration(video)
    log(f"{video.name}: {dur / 60:.1f} min, finding cuts")
    cache = cdir / "cuts.json"  # finding cuts decodes the whole film, so keep them for re-runs
    key = [video.stat().st_size, round(dur, 2)]
    saved = json.loads(cache.read_text()) if cache.exists() else {}
    found = saved["cuts"] if saved.get("key") == key else detect_cuts(video)
    cache.write_text(json.dumps({"key": key, "cuts": found}))
    cuts = [0.0] + [t for t in found if 0 < t < dur] + [dur]
    shots = [(a, b) for a, b in zip(cuts, cuts[1:]) if b - a >= 0.6]  # skip flashes and dissolve fragments
    jobs, records = [], []
    for n, (a, b) in enumerate(shots):
        for frac in (0.35, 0.7):
            t = a + (b - a) * frac
            out = cdir / f"shot{n:04d}__{t:07.2f}.jpg"
            jobs.append((video, t, out, False))
            records.append({"file": out.name, "camera": "Highlight", "source": str(video), "seconds": round(t, 2), "slog3": False,
                            "created": 0, "shot": n})
    log(f"{video.name}: {len(shots)} shots, {len(jobs)} frames to pull")
    with cf.ThreadPoolExecutor(4) as ex:
        ok = list(ex.map(lambda j: grab(*j), jobs))
    log(f"{video.name}: pulled {sum(ok)}/{len(jobs)} frames")
    trimmed = sum(trim_bars(j[2]) for j, got in zip(jobs, ok) if got)
    if trimmed:
        log(f"{video.name}: cropped black bars off {trimmed} frames")
    return [r for r in records if (cdir / r["file"]).exists()], cdir


def couple_from_faces(recs, cdir, check_dir=None):
    """Without reference photos: the bride and groom are the woman and the man seen in the most shots."""
    clusters = []  # [sum of embeddings, set of shots, sexes]
    for r in recs:
        rgb = np.asarray(Image.open(cdir / r["file"]).convert("RGB"))
        FACES[r["file"]] = fl = face_list(rgb)
        for f in sorted(fl, key=lambda f: -f["h"]):
            if f["h"] < 0.08:
                continue
            best, sim = None, 0.45
            for c in clusters:
                v = float(f["emb"] @ (c[0] / np.linalg.norm(c[0])))
                if v > sim:
                    best, sim = c, v
            if best is None:
                best = [np.zeros_like(f["emb"]), set(), [], None]
                clusters.append(best)
            best[0] = best[0] + f["emb"]
            best[1].add(r["shot"])
            best[2].append(f["sex"])
            if best[3] is None or f["h"] > best[3][0]:
                best[3] = (f["h"], r["file"])
    clusters.sort(key=lambda c: -len(c[1]))
    def pick(sex):
        for c in clusters:
            if c[2].count(sex) > len(c[2]) / 2 and len(c[1]) >= 3:
                return c
        return None
    bride, groom = pick("F"), pick("M")
    for who, c in (("bride", bride), ("groom", groom)):
        log(f"{who}: " + (f"seen in {len(c[1])} shots" if c else "not found"))
        if c and check_dir:
            shutil.copyfile(cdir / c[3][1], pathlib.Path(check_dir) / f"{who}-check.jpg")
    top = ", ".join(f"{len(c[1])} shots ({max(set(c[2]), key=c[2].count)})" for c in clusters[:6])
    log(f"most-seen faces: {top}")
    unit = lambda c: None if c is None else c[0] / np.linalg.norm(c[0])
    return unit(bride), unit(groom)


def finish(name, label, recs, cdir, results, year, genres, synopsis):
    idx = select(results)
    counts = {c: sum(1 for i in idx if c in results[i]["cats"]) for c in CAPS}
    log(f"{label}: kept {len(idx)} of {len(recs)} frames {counts}")
    lit = [BAD_LIGHT[r["file"]] for r in recs if r["file"] in BAD_LIGHT]
    if lit:
        log(f"{label}: dropped for lighting: " + ", ".join(f"{lit.count(w)} {w}" for w in sorted(set(lit))))
    if not idx:
        return
    out_dir = WORK / "final" / slug(name)
    out_dir.mkdir(parents=True, exist_ok=True)
    imgs = [Image.open(cdir / recs[i]["file"]).convert("RGB") for i in idx]
    grays = [cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2GRAY) for im in imgs]
    stats = [{"mean": results[i]["mean"], "std": results[i]["std"]} for i in idx]
    tag_list = st.auto_tags(grays, stats, torch.stack([results[i]["emb"] for i in idx]))
    free_gpu()
    st.CAPTION_PROMPT = "a wedding photo of"
    log(f"{label}: captioning {len(imgs)} frames")
    caps = st.captions(imgs)
    frames = []
    for n, i in enumerate(idx):
        r, im = recs[i], imgs[n]
        tags = tag_list[n]
        tags["wedding_shot"] = results[i]["cats"]
        tags["keywords"] = ["auto-tagged", label.lower(), r["camera"].lower()]
        base = re.sub(r"[^a-z0-9._-]+", "-", f"{slug(name)}-{pathlib.Path(r['file']).stem.lower()}")
        im.save(out_dir / f"{base}.jpg", quality=90, optimize=True)
        im.resize((640, round(im.height * 640 / im.width)), Image.LANCZOS).save(out_dir / f"{base}-t.jpg", quality=84, optimize=True)
        clip = pathlib.Path(r["source"]).stem
        frames.append({
            "file": f"{base}.jpg", "thumb": f"{base}-t.jpg", "width": im.width, "height": im.height,
            "seconds": r["seconds"], "timecode": f"{clip} {st.timecode(r['seconds'])}" if r["seconds"] else clip,
            "description": caps[n], "tags": tags, "quality": round(float(results[i]["score"]), 3),
        })
    json.dump({
        "title": name, "year": year or 0, "duration": 0, "license": "All rights reserved (own work)",
        "title_type": "Wedding Film", "genres": genres, "director": "Raghav Films", "cinematographer": "",
        "credit": "Raghav Films (own work)", "source_page": "", "synopsis": synopsis, "frames": frames,
    }, open(out_dir / "frames.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    log(f"{label}: wrote {len(frames)} frames to {out_dir}")


def classify_all(recs, cdir, refs):
    results = []
    for k in range(0, len(recs), 64):
        batch = recs[k : k + 64]
        imgs = [Image.open(cdir / r["file"]).convert("RGB") for r in batch]
        results += classify(imgs, batch, refs)
    return results


# ------------------------------------------------------------------ main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source", help='Client folder (e.g. "H:\\2025\\Bride & Groom") or a finished highlight video file')
    ap.add_argument("--year", type=int, help="Defaults to the parent folder's name if it is a year, or the video's date")
    ap.add_argument("--events", help="Comma-separated event folders to include (default: all)")
    ap.add_argument("--per-clip", type=int, default=2, help="Frames to try per clip (default 2)")
    ap.add_argument("--clips-per-camera", type=int, default=0, help="Only N clips/photos per camera folder, spread across the day (quick test)")
    ap.add_argument("--couple", help='Name for a highlight video\'s title, e.g. "Bride & Groom" (default: from the file name)')
    ap.add_argument("--check-dir", help="Save the face picked as bride and as groom here, to check them")
    a = ap.parse_args()
    WORK.mkdir(parents=True, exist_ok=True)
    src = pathlib.Path(a.source)

    if src.is_file():  # ---- a finished highlight film
        couple = a.couple or re.split(r"\s+(wedding|highlight|reception|sangeet|mehndi|baraat|baarat|walima|nikk?ah)\b", src.stem, flags=re.I)[0].strip()
        kind = re.sub(r"\s*4k\s*$", "", src.stem[len(couple):], flags=re.I).strip() or "Highlight"
        year = a.year or time.localtime(os.path.getmtime(src)).tm_year
        recs, cdir = extract_highlight(src, f"{couple} {kind}")
        refs = (reference(src.parent / "faces" / "bride.jpg"), reference(src.parent / "faces" / "groom.jpg"))
        if refs[0] is None and refs[1] is None:
            refs = couple_from_faces(recs, cdir, a.check_dir)
        results = classify_all(recs, cdir, refs)
        finish(f"{couple} — {kind}", kind, recs, cdir, results, year, ["Wedding", kind], f"{kind}, {couple}.")
        log("done. Import with: node scripts/import-frames.js --dir data/wedding-work/final")
        return

    client = src
    if not client.is_dir():
        sys.exit(f"Not a folder or video: {client}")
    year = a.year or (int(client.parent.name) if client.parent.name.isdigit() else None)
    events = discover(client, {e.strip().lower() for e in a.events.split(",")} if a.events else None)
    if not events:
        sys.exit("No event folders with footage found.")
    if LUT_SOURCE.exists():
        shutil.copyfile(LUT_SOURCE, WORK / "slog3.cube")
    else:
        log(f"warning: LUT not found at {LUT_SOURCE}; S-Log3 frames will look flat")
    refs = (reference(client / "faces" / "bride.jpg"), reference(client / "faces" / "groom.jpg"))
    log(f"{client.name} ({year}): events {', '.join(e for e, _ in events)}; face references: bride {'yes' if refs[0] is not None else 'no'}, groom {'yes' if refs[1] is not None else 'no'}")
    if refs[0] is None and refs[1] is None:
        log("no faces/bride.jpg or groom.jpg: Bride Solo / Groom Solo will be CLIP guesses, less reliable")
    for event, cams in events:
        recs, cdir = extract(event, cams, a.per_clip, a.clips_per_camera)
        results = classify_all(recs, cdir, refs)
        finish(f"{client.name} — {event}", event, recs, cdir, results, year, ["Wedding", event], f"{event} coverage, {client.name}.")
    log("done. Import with: node scripts/import-frames.js --dir data/wedding-work/final")


if __name__ == "__main__":
    main()
