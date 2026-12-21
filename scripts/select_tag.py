"""Stage 2 (GPU): choose the best, most varied frames per film, then caption and tag them.

Reads data/frame-work/candidates/<slug>/ (from extract_frames.py) and writes
data/frame-work/final/<slug>/ (full + thumb JPEGs) and data/frame-work/final/<slug>/frames.json.
Films already tagged are skipped, so it can run while stage 1 is still downloading.

    python scripts/select_tag.py            # every extracted film
    python scripts/select_tag.py spring     # only matching slugs
"""
import json
import os
import pathlib
import re
import sys
import time

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
# transformers would otherwise import the installed TensorFlow, whose protobuf version clashes; PyTorch only.
os.environ.setdefault("USE_TF", "0")
os.environ.setdefault("USE_TORCH", "1")
os.environ.setdefault("TRANSFORMERS_NO_TF", "1")

import cv2
import numpy as np
import torch
from PIL import Image

# OpenCV's own thread pool alongside PyTorch's can crash natively on Windows; face detection is cheap, so run it single-threaded.
cv2.setNumThreads(0)

sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # film titles in other scripts would crash the console encoding
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = pathlib.Path(__file__).resolve().parents[1]
WORK = ROOT / "data" / "frame-work"
CAND = WORK / "candidates"
FINAL = WORK / "final"
DEV = "cuda" if torch.cuda.is_available() else "cpu"


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ------------------------------------------------------------------ models
_clip = None
_blip = None


def clip_model():
    global _clip
    if _clip is None:
        import open_clip

        model, _, preprocess = open_clip.create_model_and_transforms("ViT-H-14", pretrained="laion2b_s32b_b79k", device=DEV)
        model.eval()
        if DEV == "cuda":
            model = model.half()
        tok = open_clip.get_tokenizer("ViT-H-14")
        _clip = (model, preprocess, tok)
    return _clip


def blip_model():
    global _blip
    if _blip is None:
        from transformers import Blip2ForConditionalGeneration, Blip2Processor

        proc = Blip2Processor.from_pretrained("Salesforce/blip2-opt-2.7b")
        model = Blip2ForConditionalGeneration.from_pretrained("Salesforce/blip2-opt-2.7b", torch_dtype=torch.float16 if DEV == "cuda" else torch.float32).to(DEV)
        model.eval()
        _blip = (model, proc)
    return _blip


@torch.no_grad()
def embed_images(images, bs=32):
    model, preprocess, _ = clip_model()
    out = []
    for i in range(0, len(images), bs):
        batch = torch.stack([preprocess(im) for im in images[i : i + bs]]).to(DEV)
        if DEV == "cuda":
            batch = batch.half()
        f = model.encode_image(batch).float()
        out.append(torch.nn.functional.normalize(f, dim=-1).cpu())
    return torch.cat(out)


_text_cache = {}


@torch.no_grad()
def embed_texts(texts):
    key = tuple(texts)
    if key not in _text_cache:
        model, _, tok = clip_model()
        f = model.encode_text(tok(texts).to(DEV)).float()
        _text_cache[key] = torch.nn.functional.normalize(f, dim=-1).cpu()
    return _text_cache[key]


def zero_shot(img_emb, classes):
    """classes: {label: [prompt, ...]} -> {label: probability} (prompt ensembles averaged)."""
    labels = list(classes)
    protos = []
    for lab in labels:
        t = embed_texts([f"a film still, {p}" for p in classes[lab]])
        protos.append(torch.nn.functional.normalize(t.mean(0), dim=-1))
    logits = 100.0 * img_emb @ torch.stack(protos).T
    probs = logits.softmax(-1)
    return [{lab: float(p[j]) for j, lab in enumerate(labels)} for p in probs]


# ------------------------------------------------------------------ prompts
SHOT = {
    "Extreme Wide": ["an extreme wide shot of a vast landscape where people look tiny", "an extreme long establishing shot"],
    "Wide": ["a wide shot showing full figures head to toe in their surroundings", "a long shot of a whole room or street"],
    "Medium Wide": ["a medium wide shot framing people from the knees up"],
    "Medium": ["a medium shot framing a person from the waist up"],
    "Medium Close-Up": ["a medium close-up framing a person from the chest up"],
    "Close-Up": ["a close-up of a face filling the frame"],
    "Extreme Close-Up": ["an extreme close-up of eyes or a tiny detail"],
    "Insert": ["an insert shot of an object, a hand or a letter"],
}
ANGLE = {
    "Eye Level": ["an eye-level shot"],
    "Low Angle": ["a low angle shot looking up at the subject"],
    "High Angle": ["a high angle shot looking down on the subject"],
    "Overhead": ["a top-down overhead shot looking straight down"],
    "Aerial": ["an aerial view from high in the sky"],
}
ATMOS = {
    "Fog": ["thick fog or mist"], "Rain": ["heavy rain falling"], "Snow": ["snow falling or covering the ground"],
    "Smoke": ["smoke filling the air"], "Clear": ["clear air with good visibility", "an ordinary scene"],
}
IE = {"Interior": ["an indoor scene inside a room or building"], "Exterior": ["an outdoor scene outside under the sky"]}
TIME = {
    "Day": ["a scene in bright daylight"],
    "Night": ["a scene at night in darkness"],
    "Sunset": ["a scene at sunset with a glowing sky"],
    "Dusk": ["a scene at dusk in blue twilight"],
}
PEOPLE = {
    "None": ["a scene with no people", "an empty landscape", "an empty room"],
    "1 Person": ["a single person alone"],
    "2 People": ["two people together"],
    "3 People": ["three people"],
    "Group": ["a small group of people"],
    "Crowd": ["a large crowd of people"],
}
LOCATION = {
    "City": ["a city with buildings"], "Street": ["a street in a town"], "Architecture": ["striking architecture"], "Station": ["a train station"],
    "Bridge": ["a bridge"], "Road": ["a road"], "Home": ["a living room inside a house"], "Bedroom": ["a bedroom"], "Office": ["an office"],
    "Workshop": ["a workshop or factory"], "Concert": ["a stage performance"], "Venue": ["a ballroom, nightclub or restaurant"],
    "Coast": ["a beach or coastline"], "Ocean": ["the open sea"], "Lake": ["a lake"], "River": ["a river"], "Forest": ["a forest"],
    "Field": ["a field or meadow"], "Mountains": ["mountains"], "Desert": ["a desert"], "Snow": ["a snowy landscape"], "Sky": ["the sky and clouds"],
}
LIGHT_SOURCE = {
    "Daylight": ["natural daylight"], "Sunny": ["bright sunshine with hard shadows"], "Overcast": ["flat overcast light"],
    "Golden Hour": ["warm golden hour sunlight"], "Window Light": ["light coming through a window"], "Moonlight": ["cold moonlight at night"],
    "Practical": ["lamps visible in the frame lighting the scene"], "Artificial": ["artificial studio lighting"], "Firelight": ["firelight or candlelight"],
}
QUALITY = {"good": ["a beautiful cinematic film still with striking composition"], "bad": ["a blurry, badly composed, boring frame"]}
# Safety screen: frames that look like nudity or sexual content are never kept.
NSFW = {
    "nsfw": ["a naked person", "explicit nudity", "a topless woman", "a sexual scene", "a nude body"],
    "ok": ["people wearing clothes", "a person fully dressed", "a landscape", "a room interior", "a title card", "a close-up of a clothed face"],
}
NSFW_LIMIT = 0.35


def nsfw_flags(img_emb):
    return [p["nsfw"] > NSFW_LIMIT for p in zero_shot(img_emb, NSFW)]


TEXTCARD = {
    "text": ["a title card with text on a plain background", "opening credits with names", "a silent film intertitle with words on a black background", "a blank screen"],
    "scene": ["a scene from a movie with people", "a landscape in a movie", "a room in a movie"],
}

CAPTION_PROMPT = "a film still of"
STRIP = re.compile(r"^(there is |this is |an? )?(black and white |black-and-white |old |vintage |animated |cartoon |3d )?(film still|photo|photograph|image|picture|still|screenshot|scene)s? (of|from|showing) ", re.I)


def clean_caption(c):
    c = c.strip().rstrip(".")
    for _ in range(2):
        c = STRIP.sub("", c)
    # Captioners sometimes invent film titles; keep only the literal description.
    c = re.sub(r"\b(in|from) (the|a|an) (\w+ )?(movie|film|series|show|game)\b.*$", "", c, flags=re.I)
    c = re.sub(r"[\"'“”‘’].*$", "", c).strip(" ,-")
    return (c[:1].upper() + c[1:]) if c else ""


@torch.no_grad()
def captions(images, bs=8):
    model, proc = blip_model()
    out = []
    for i in range(0, len(images), bs):
        batch = images[i : i + bs]
        inputs = proc(images=batch, text=[CAPTION_PROMPT] * len(batch), return_tensors="pt").to(DEV, torch.float16 if DEV == "cuda" else torch.float32)
        ids = model.generate(**inputs, max_new_tokens=32, num_beams=3, repetition_penalty=1.3)
        out += [clean_caption(t) for t in proc.batch_decode(ids, skip_special_tokens=True)]
    return out


# ------------------------------------------------------------------ image helpers
FACES = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")


def faces(gray):
    h = gray.shape[0]
    found = FACES.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=7, minSize=(int(h * 0.05), int(h * 0.05)))
    return [tuple(map(int, f)) for f in found]


def crop_box(grays):
    tops, bots, lefts, rights = [], [], [], []
    for g in grays:
        rows = np.where(g.mean(axis=1) > 20)[0]
        cols = np.where(g.mean(axis=0) > 20)[0]
        if len(rows) < 10 or len(cols) < 10:
            continue
        tops.append(rows[0]); bots.append(rows[-1]); lefts.append(cols[0]); rights.append(cols[-1])
    if not tops:
        return None
    h, w = grays[0].shape
    t, b = int(np.percentile(tops, 10)), int(np.percentile(bots, 90))
    l, r = int(np.percentile(lefts, 10)), int(np.percentile(rights, 90))
    t = t if t > h * 0.015 else 0
    l = l if l > w * 0.015 else 0
    b = b if b < h * 0.985 else h - 1
    r = r if r < w * 0.985 else w - 1
    return (l, t, r + 1, b + 1)


def shot_from_face(ratio):
    if ratio > 0.5:
        return "Extreme Close-Up"
    if ratio > 0.28:
        return "Close-Up"
    if ratio > 0.17:
        return "Medium Close-Up"
    if ratio > 0.105:
        return "Medium"
    if ratio > 0.065:
        return "Medium Wide"
    return None


def timecode(s):
    s = int(round(s))
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


# ------------------------------------------------------------------ per film
def process(slug):
    cdir = CAND / slug
    meta = json.load(open(cdir / "done.json", encoding="utf-8"))
    out_dir = FINAL / slug
    if (out_dir / "frames.json").exists():
        log(f"skip  {meta['title']} (already tagged)")
        return
    out_dir.mkdir(parents=True, exist_ok=True)
    files = sorted(cdir.glob("c_*.jpg"))
    imgs = [Image.open(f).convert("RGB") for f in files]
    grays = [cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2GRAY) for im in imgs]
    box = crop_box(grays)
    if box:
        imgs = [im.crop(box) for im in imgs]
        grays = [g[box[1] : box[3], box[0] : box[2]] for g in grays]

    feature = meta["duration"] > 1800
    want = 40 if feature else int(np.clip(round(meta["duration"] / 30), 12, 24))

    # basic exposure screen
    stats = []
    for g in grays:
        small = cv2.resize(g, (480, int(480 * g.shape[0] / g.shape[1]))).astype(np.float32) / 255
        stats.append({"mean": float(small.mean()), "std": float(small.std()), "sharp": float(cv2.Laplacian((small * 255).astype(np.uint8), cv2.CV_64F).var())})
    keep = [i for i, s in enumerate(stats) if 0.05 < s["mean"] < 0.95 and s["std"] > 0.04]

    emb = embed_images([imgs[i] for i in keep])
    text = zero_shot(emb, TEXTCARD)
    qual = zero_shot(emb, QUALITY)
    unsafe = nsfw_flags(emb)
    rows = []
    for j, i in enumerate(keep):
        if text[j]["text"] > 0.5 or unsafe[j]:
            continue
        rows.append((i, j))
    if any(unsafe):
        log(f"      safety screen dropped {sum(unsafe)} candidate frame(s)")
    if not rows:
        log(f"WARN  {meta['title']}: no usable frames")
        return
    sharp = np.array([stats[i]["sharp"] for i, _ in rows])
    sharp_z = (np.log1p(sharp) - np.log1p(sharp).mean()) / (np.log1p(sharp).std() + 1e-6)
    score = np.array([qual[j]["good"] for _, j in rows]) + 0.08 * np.clip(sharp_z, -2, 2)
    order = np.argsort(-score)

    chosen = []
    for thr in (0.86, 0.9, 0.94):
        for k in order:
            if len(chosen) >= want:
                break
            if k in chosen:
                continue
            e = emb[rows[k][1]]
            if all(float(e @ emb[rows[c][1]]) < thr for c in chosen):
                chosen.append(k)
        if len(chosen) >= want:
            break
    chosen.sort(key=lambda k: rows[k][0])  # film order
    sel = [rows[k] for k in chosen]
    sel_emb = torch.stack([emb[j] for _, j in sel])

    tag_list = auto_tags([grays[i] for i, _ in sel], [stats[i] for i, _ in sel], sel_emb)
    caps = captions([imgs[i] for i, _ in sel])
    frames = []
    for n, ((i, j), cap) in enumerate(zip(sel, caps)):
        im = imgs[i]
        tags = tag_list[n]

        sec = float(files[i].stem[2:])
        base = f"{slug}-{int(sec):05d}"
        full = im.copy()
        if full.width > 1920:
            full = full.resize((1920, round(full.height * 1920 / full.width)), Image.LANCZOS)
        full.save(out_dir / f"{base}.jpg", quality=90, optimize=True)
        th = im.resize((640, round(im.height * 640 / im.width)), Image.LANCZOS)
        th.save(out_dir / f"{base}-t.jpg", quality=84, optimize=True)
        frames.append({
            "file": f"{base}.jpg", "thumb": f"{base}-t.jpg", "width": full.width, "height": full.height,
            "seconds": round(sec, 2), "timecode": timecode(sec), "description": cap, "tags": tags,
            "quality": round(float(score[chosen[n]]), 3),
        })

    json.dump({**meta, "slug": slug, "crop": box, "frames": frames}, open(out_dir / "frames.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    log(f"done  {meta['title']}: {len(frames)} frames chosen from {len(files)} candidates (crop {box})")


def auto_tags(grays, stats, sel_emb):
    """Camera, light and setting tags for each frame. grays, stats and sel_emb (CLIP embeddings) are aligned."""
    zs = {name: zero_shot(sel_emb, cls) for name, cls in
          {"shot": SHOT, "angle": ANGLE, "ie": IE, "time": TIME, "people": PEOPLE, "loc": LOCATION, "src": LIGHT_SOURCE, "atmos": ATMOS}.items()}
    binary = lambda pos, neg: zero_shot(sel_emb, {"y": [pos], "n": [neg]})
    silh = binary("a dark silhouette against a bright background", "a normally lit subject")
    back = binary("a subject backlit with light glowing behind them", "a subject lit from the front")
    out = []
    for n, g in enumerate(grays):
        fcs = faces(cv2.resize(g, (960, int(960 * g.shape[0] / g.shape[1]))))
        fh = max((f[3] for f in fcs), default=0) / (960 * g.shape[0] / g.shape[1])
        st = stats[n]
        tags = {}

        shot = shot_from_face(fh) if fcs else None
        if not shot:
            p = zs["shot"][n]
            if fcs:
                p = {k: v for k, v in p.items() if k not in ("Insert", "Extreme Wide")}
            shot = max(p, key=p.get)
        tags["shot_type"] = shot

        a = zs["angle"][n]
        top = max(a, key=a.get)
        if a[top] >= (0.4 if top == "Eye Level" else 0.6):
            tags["camera_angle"] = top

        ie = zs["ie"][n]
        tags["int_ext"] = max(ie, key=ie.get)

        t = zs["time"][n]
        top = max(t, key=t.get)
        if t[top] >= 0.7 and not (tags["int_ext"] == "Interior" and top != "Night"):
            tags["time_of_day"] = top

        pp = zs["people"][n]
        top = max(pp, key=pp.get)
        if fcs and top == "None":
            top = {1: "1 Person", 2: "2 People", 3: "3 People"}.get(len(fcs), "Group")
        tags["people"] = top

        loc = sorted(zs["loc"][n].items(), key=lambda kv: -kv[1])
        locs = [loc[0][0]] if loc[0][1] >= 0.15 else []
        if locs and loc[1][1] >= 0.15 and loc[1][1] >= 0.6 * loc[0][1]:
            locs.append(loc[1][0])
        if locs:
            tags["location"] = locs

        lighting = []
        if st["std"] > 0.27:
            lighting.append("High Contrast")
        elif st["std"] < 0.13:
            lighting.append("Low Contrast")
        if silh[n]["y"] > 0.85:
            lighting.append("Silhouette")
        if back[n]["y"] > 0.85:
            lighting.append("Backlight")
        if lighting:
            tags["lighting"] = lighting

        s = zs["src"][n]
        top = max(s, key=s.get)
        if s[top] >= 0.5:
            tags["lighting_type"] = [top]

        at = zs["atmos"][n]
        top = max(at, key=at.get)
        if top != "Clear" and at[top] >= 0.6:
            tags["atmosphere"] = [top]

        framing = []
        small = cv2.resize(g, (96, 54)).astype(np.float32)
        left, right = small[:, :48], np.fliplr(small[:, 48:])
        if np.corrcoef(left.ravel(), right.ravel())[0, 1] > 0.8:
            framing.append("Symmetrical")
        if fcs:
            x, y, w, h = max(fcs, key=lambda f: f[2] * f[3])
            cx = (x + w / 2) / 960
            if 0.43 < cx < 0.57:
                framing.append("Centered")
            elif 0.27 < cx < 0.4 or 0.6 < cx < 0.73:
                framing.append("Rule of Thirds")
        if framing:
            tags["framing"] = framing
        tags["keywords"] = ["auto-tagged"]
        out.append(tags)
    return out


def run_once(only=None, failed=None):
    slugs = sorted(p.name for p in CAND.iterdir() if (p / "done.json").exists() and not (FINAL / p.name / "frames.json").exists())
    if only:
        slugs = [s for s in slugs if only in s]
    for s in slugs:
        if failed is not None and s in failed:
            continue
        try:
            process(s)
        except Exception as e:
            import traceback

            traceback.print_exc()
            log(f"FAIL  {s}: {e}")
            if failed is not None:
                failed.add(s)
    return len(slugs)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    only = args[0] if args else None
    log(f"tagging on {DEV}")
    if "--watch" not in sys.argv:
        run_once(only)
        return
    # Watch mode: tag each film as stage 1 finishes it, until stage 1 reports it is finished.
    failed = set()
    extract_log = WORK / "extract.log"
    while True:
        run_once(only, failed)
        finished = extract_log.exists() and "finished" in extract_log.read_text(encoding="utf-8", errors="ignore")
        if finished:
            run_once(only, failed)
            log("watch: stage 1 finished and every extracted film is tagged")
            break
        time.sleep(30)


if __name__ == "__main__":
    main()
