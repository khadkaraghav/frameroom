"""Find more films that are legal to reuse, on Wikimedia Commons (metadata lookups only, nothing is downloaded).

Rules:
  * Released 1930 or earlier: public domain in the US.
  * Released 1931 or later: only if on Wikipedia's "List of films in the public domain in the United States"
    and the entry carries no note about underlying copyrighted material or disputes.
  * Open licences: CC0, CC BY, CC BY-SA only (no NC/ND).
  * Skips trailers, clips, excerpts and colourised versions (colourisation creates a new copyright).

Writes scripts/film-candidates.json and FILM-CANDIDATES.md for review.
"""
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
UA = {"User-Agent": "FrameroomResearch/1.0 (personal reference library; paced metadata lookups)"}
API = "https://commons.wikimedia.org/w/api.php?"
EXCLUDE_WORDS = re.compile(r"trailer|excerpt|\bclip\b|scene from|coloriz|colouris|preview|teaser|making of|behind the scenes|sample|reel\b", re.I)
SKIP_TITLES = {"night of the living dead", "the birth of a nation", "birth of a nation"}  # graphic gore / racist propaganda


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def get(url):
    for attempt in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 30 * (attempt + 1)
            log(f"rate limited, waiting {wait}s")
            time.sleep(wait)
        except Exception:
            time.sleep(10 * (attempt + 1))
    raise RuntimeError("Wikimedia unavailable")


def norm(t):
    t = re.sub(r"\(.*?\)", "", t.lower())
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def search(q, limit=100):
    d = get(API + urllib.parse.urlencode({"action": "query", "list": "search", "srsearch": q, "srnamespace": 6, "srlimit": limit, "format": "json"}))
    time.sleep(1.2)
    return [h["title"] for h in d.get("query", {}).get("search", [])]


def info(names):
    out = []
    for i in range(0, len(names), 40):
        d = get(API + urllib.parse.urlencode({"action": "query", "titles": "|".join(names[i : i + 40]), "prop": "imageinfo", "iiprop": "size|url|extmetadata",
                                              "iiextmetadatafilter": "LicenseShortName|DateTimeOriginal|ObjectName", "format": "json"}))
        time.sleep(1.2)
        for p in d.get("query", {}).get("pages", {}).values():
            ii = (p.get("imageinfo") or [{}])[0]
            if not ii.get("url"):
                continue
            em = ii.get("extmetadata", {})
            out.append({"name": p["title"], "w": ii.get("width"), "h": ii.get("height"), "size": ii.get("size"), "dur": round(ii.get("duration") or 0),
                        "url": ii["url"], "license": em.get("LicenseShortName", {}).get("value", "")})
    return out


def license_ok(lic):
    l = lic.lower()
    if any(x in l for x in ("nc", "nd", "fair use", "non-free")):
        return False
    return any(x in l for x in ("public domain", "pd", "cc0", "cc by", "cc-by"))


def pd_list():
    raw = None
    try:
        q = urllib.parse.urlencode({"action": "parse", "page": "List of films in the public domain in the United States", "prop": "wikitext", "format": "json"})
        raw = get("https://en.wikipedia.org/w/api.php?" + q)["parse"]["wikitext"]["*"]
    except Exception as e:
        log("could not fetch the Wikipedia list:", e)
        return []
    films = []
    for line in raw.splitlines():
        if not line.startswith("|") or "''[[" not in line:
            continue
        m = re.search(r"''\[\[([^\]|]+)(?:\|([^\]]+))?\]\]''", line)
        y = re.search(r"\|\|\s*(\d{4})", line)
        if not m or not y:
            continue
        title = (m.group(2) or m.group(1)).strip()
        flagged = bool(re.search(r"efn[^}]*(copyright|dispute|rights|still under|music|novel|story)", line, re.I))
        films.append({"title": title, "year": int(y.group(1)), "flagged": flagged})
    return films


def main():
    have = {norm(f["title"]) for f in json.load(open(ROOT / "scripts" / "film-sources.json", encoding="utf-8"))}
    found = {}

    def consider(cands, title, year, rule, min_dur):
        for c in cands:
            base = c["name"][5:].rsplit(".", 1)[0]
            if c["dur"] < min_dur or EXCLUDE_WORDS.search(base) or not license_ok(c["license"]):
                continue
            key = (norm(title or base), year)
            if norm(title or base) in have or norm(title or base) in SKIP_TITLES:
                continue
            prev = found.get(key)
            score = ((c["h"] or 0) * (c["w"] or 0), -(c["size"] or 0))
            if not prev or score > prev["_score"]:
                found[key] = {**c, "title": title or re.sub(r"\s*\(.*$", "", base).strip(), "year": year, "rule": rule, "_score": score}

    # 1) Silent era, by year in the file name.
    for year in range(1912, 1931):
        names = search(f'filetype:video intitle:"({year})"', 100) + search(f'filetype:video intitle:"{year}" film', 100)
        names = list(dict.fromkeys(names))
        cands = info(names) if names else []
        for c in cands:
            base = c["name"][5:]
            m = re.match(r"(.+?)\s*\((\d{4})", base)
            if not m or int(m.group(2)) != year:
                continue
            consider([c], m.group(1).strip(" -_"), year, "Released before 1931", 15 * 60)
        log(f"{year}: {sum(1 for k in found if k[1] == year)} usable")

    # 2) Later films on Wikipedia's US public-domain list.
    later = [f for f in pd_list() if f["year"] >= 1931 and not f["flagged"] and norm(f["title"]) not in have and norm(f["title"]) not in SKIP_TITLES]
    log(f"{len(later)} later films on the Wikipedia public-domain list to look up")
    for f in later:
        try:
            names = search(f'filetype:video intitle:"{f["title"]}"', 15)
            if names:
                consider(info(names), f["title"], f["year"], "US public-domain list", 40 * 60)
        except Exception as e:
            log("!", f["title"], e)

    # 3) Open-licence films (Blender Studio and others).
    for q in ['filetype:video "Blender Open Movie"', 'filetype:video "Blender Foundation"', 'filetype:video "open movie" incategory:"CC-BY-4.0"']:
        names = search(q, 50)
        for c in info(names) if names else []:
            base = c["name"][5:].rsplit(".", 1)[0]
            if "cc" not in c["license"].lower():
                continue
            t = re.sub(r"\s*[-–(].*$", "", base).strip()
            consider([c], t, 0, "Creative Commons", 3 * 60)

    rows = sorted(found.values(), key=lambda r: (r["year"] or 9999, r["title"]))
    for r in rows:
        r.pop("_score", None)
        r["page"] = "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(r["name"].replace(" ", "_"))
        r["minutes"] = round(r["dur"] / 60)
    json.dump(rows, open(ROOT / "scripts" / "film-candidates.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    tot = sum(r["size"] or 0 for r in rows)
    lines = ["# Candidate films (batch 2, for review)", "", f"{len(rows)} films, {tot / 1e9:.0f} GB combined. Nothing has been downloaded.", "",
             "| # | Film | Year | Rule | Licence | Resolution | Length | Size |", "|---|---|---|---|---|---|---|---|"]
    for i, r in enumerate(rows, 1):
        lines.append(f"| {i} | [{r['title']}]({r['page']}) | {r['year'] or ''} | {r['rule']} | {r['license']} | {r['w']}×{r['h']} | {r['minutes']} min | {(r['size'] or 0) / 1e9:.2f} GB |")
    open(ROOT / "FILM-CANDIDATES.md", "w", encoding="utf-8").write("\n".join(lines) + "\n")
    log(f"done: {len(rows)} candidate films, {tot / 1e9:.0f} GB")


if __name__ == "__main__":
    main()
