"""Stage 1: download each approved film once, pull evenly spaced candidate frames, then delete the film.

Reads scripts/film-sources.json. Writes data/frame-work/candidates/<slug>/c_<seconds>.jpg plus done.json.
Safe to re-run: finished films are skipped and partial downloads resume.

    python scripts/extract_frames.py            # all films
    python scripts/extract_frames.py spring     # only films whose slug contains "spring"
"""
import concurrent.futures as cf
import json
import pathlib
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request

# Log lines include film and file names in other scripts (Cyrillic, German...); the Windows console default can't encode them.
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = pathlib.Path(__file__).resolve().parents[1]
WORK = ROOT / "data" / "frame-work"
VIDEO_DIR = WORK / "video"
CAND_DIR = WORK / "candidates"
UA = "FrameroomFrameExtractor/1.0 (personal reference library; one sequential download per film)"
PAUSE = 8  # seconds between downloads, to stay well inside Wikimedia's rate limits


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def api_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception:
            time.sleep(10 * (attempt + 1))
    raise RuntimeError("Wikimedia API unavailable")


def pick_url(film):
    """Prefer Wikimedia's 1080p transcode when the original is larger than 1080p."""
    if film["source"] != "Wikimedia Commons" or (film.get("height") or 0) <= 1100:
        return film["url"]
    q = urllib.parse.urlencode({"action": "query", "prop": "videoinfo", "viprop": "derivatives", "titles": "File:" + film["file"], "format": "json"})
    pages = api_json("https://commons.wikimedia.org/w/api.php?" + q)["query"]["pages"]
    for p in pages.values():
        for d in (p.get("videoinfo") or [{}])[0].get("derivatives", []):
            if d.get("transcodekey") == "1080p.vp9.webm":
                return d["src"]
    return film["url"]


def download(url, dest):
    for attempt in range(6):
        r = subprocess.run(
            ["curl", "-L", "--fail", "--silent", "--show-error", "-A", UA, "-C", "-", "--retry", "4", "--retry-delay", "30", "-o", str(dest), url]
        )
        if r.returncode == 0 and dest.exists() and dest.stat().st_size > 1_000_000:
            return
        wait = 120 * (attempt + 1)
        log(f"   download failed (curl exit {r.returncode}); retrying in {wait}s")
        time.sleep(wait)
    raise RuntimeError("download failed")


def duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)], capture_output=True, text=True)
    return float(json.loads(out.stdout)["format"]["duration"])


def timestamps(dur):
    if dur > 1800:  # feature: skip opening titles and end credits
        n = min(160, max(90, int(dur / 40)))
        start, end = max(60.0, dur * 0.02), dur * 0.955
    else:  # short: Blender shorts have long end credits
        n = min(90, max(40, int(dur / 6)))
        start, end = max(5.0, dur * 0.03), dur * 0.86
    return [start + (end - start) * (i + 0.5) / n for i in range(n)]


# Convert video-range Y'CbCr to the full-range BT.601 that JPEG viewers expect; without this, browsers show
# the frames washed out (grey blacks, dull whites).
VF = "scale=trunc(iw*sar/2)*2:ih,setsar=1,scale='min(1920,iw)':-2:out_color_matrix=bt601:out_range=pc,format=yuvj420p"


def grab(src, t, out):
    if out.exists():
        return True
    r = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", str(src), "-frames:v", "1", "-vf", VF, "-q:v", "2", "-y", str(out)],
        capture_output=True,
    )
    return r.returncode == 0 and out.exists()


SHARED_TITLES = set()


def folder(film):
    """Folder name for a film; adds the year when two approved films share a title."""
    s = slug(film["title"])
    return f"{s}-{film['year']}" if s in SHARED_TITLES else s


def process(film):
    s = folder(film)
    cdir = CAND_DIR / s
    if (cdir / "done.json").exists():
        log(f"skip  {film['title']} (already extracted)")
        return
    cdir.mkdir(parents=True, exist_ok=True)
    VIDEO_DIR.mkdir(parents=True, exist_ok=True)
    url = pick_url(film)
    ext = pathlib.PurePosixPath(urllib.parse.urlparse(url).path).suffix or ".webm"
    video = VIDEO_DIR / f"{s}{ext}"
    log(f"get   {film['title']} ({film['year']}) <- {urllib.parse.unquote(url.split('?')[0].rsplit('/', 1)[-1])}")
    t0 = time.time()
    download(url, video)
    mb = video.stat().st_size / 1e6
    log(f"      {mb:.0f} MB in {time.time() - t0:.0f}s")
    dur = duration(video)
    expected = (film.get("minutes") or 0) * 60
    if expected and dur < 0.85 * expected and url != film["url"]:
        # Some Wikimedia transcodes are truncated; fall back to the original upload.
        log(f"      transcode is only {dur / 60:.1f} of {expected / 60:.0f} min; using the original file")
        video.unlink()
        url = film["url"]
        ext = pathlib.PurePosixPath(urllib.parse.urlparse(url).path).suffix or ".webm"
        video = VIDEO_DIR / f"{s}{ext}"
        time.sleep(PAUSE)
        download(url, video)
        mb = video.stat().st_size / 1e6
        dur = duration(video)
    if expected and dur < 0.85 * expected:
        log(f"      warning: file runs {dur / 60:.1f} min, listed as {expected / 60:.0f} min")
    times = timestamps(dur)
    with cf.ThreadPoolExecutor(4) as ex:
        ok = sum(ex.map(lambda t: grab(video, t, cdir / f"c_{t:08.2f}.jpg"), times))
    if ok < 0.5 * len(times):
        # A header can claim the full running time even when the file is truncated (some Commons uploads are).
        video.unlink()
        raise RuntimeError(f"only {ok}/{len(times)} frames decoded; the source file looks broken")
    json.dump(
        {"title": film["title"], "year": film["year"], "duration": dur, "candidates": ok, "source_url": url, "source_page": film["page"], "license": film["license"], "downloaded_mb": round(mb)},
        open(cdir / "done.json", "w", encoding="utf-8"),
        indent=1,
    )
    video.unlink()
    log(f"done  {film['title']}: {ok}/{len(times)} candidate frames, film deleted")


def main():
    films = json.load(open(ROOT / "scripts" / "film-sources.json", encoding="utf-8"))
    counts = {}
    for f in films:
        counts[slug(f["title"])] = counts.get(slug(f["title"]), 0) + 1
    SHARED_TITLES.update(k for k, n in counts.items() if n > 1)
    only = sys.argv[1] if len(sys.argv) > 1 else None
    if only:
        films = [f for f in films if only in slug(f["title"])]
    films.sort(key=lambda f: f["bytes"])  # small first, so problems surface early
    log(f"{len(films)} film(s) to process")
    failed = []
    for f in films:
        try:
            if not (CAND_DIR / folder(f) / "done.json").exists():
                process(f)
                time.sleep(PAUSE)
        except Exception as e:
            log(f"FAIL  {f['title']}: {e}")
            failed.append(f["title"])
    log("finished" + (f"; failed: {', '.join(failed)}" if failed else "; all films extracted"))


if __name__ == "__main__":
    main()
