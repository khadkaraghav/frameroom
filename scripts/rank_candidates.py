"""Rank HD candidate films by how many Wikipedia editions use the film's file (a notability proxy).

Reads scripts/film-candidates-hd.json, writes scripts/film-batch2.json (ranked) and FILM-CANDIDATES.md.
Metadata lookups only.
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
JUNK = re.compile(r"lighting hacks|round cap curves|blender \d|tutorial|in progress", re.I)
ALREADY = re.compile(r"^(sintel|tears of steel)", re.I)
# Left out by default: blackface scenes; and a duplicate listed under its German title ("Waxworks" stays).
EXCLUDED = re.compile(r"^(the jazz singer|das wachsfigurenkabinett)$", re.I)
BATCH = int(sys.argv[1]) if len(sys.argv) > 1 else 100


def get(url):
    for attempt in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(int(e.headers.get("Retry-After") or 0) or 30 * (attempt + 1))
    raise RuntimeError("rate limited")


def norm(t):
    return re.sub(r"[^a-z0-9]+", " ", re.sub(r"\(.*?\)", "", t.lower())).strip()


have = [norm(f["title"]) for f in json.load(open(ROOT / "scripts" / "film-sources.json", encoding="utf-8"))]
rows, seen_files = [], set()
for r in sorted(json.load(open(ROOT / "scripts" / "film-candidates-hd.json", encoding="utf-8")), key=lambda r: r["year"] or 9999):
    t = norm(r["title"])
    if JUNK.search(r["name"]) or ALREADY.search(r["title"]) or EXCLUDED.search(r["title"].strip()) or r["name"] in seen_files:
        continue
    if any(t == h or t.startswith(h + " ") for h in have):  # e.g. "Sunrise - A Song of Two Humans" is already in as "Sunrise"
        continue
    seen_files.add(r["name"])
    rows.append(r)
usage = {}
names = [r["name"] for r in rows]
for i in range(0, len(names), 40):
    chunk = names[i : i + 40]
    params = {"action": "query", "titles": "|".join(chunk), "prop": "globalusage", "gulimit": "max", "gunamespace": 0, "format": "json"}
    while True:
        d = get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params))
        for p in d.get("query", {}).get("pages", {}).values():
            wikis = usage.setdefault(p["title"], set())
            for u in p.get("globalusage", []):
                if u["wiki"].endswith("wikipedia.org"):
                    wikis.add(u["wiki"])
        if "continue" not in d:
            break
        params.update(d["continue"])
        time.sleep(1)
    time.sleep(1.2)

for r in rows:
    w = usage.get(r["name"], set())
    r["wikis"] = len(w)
    r["enwiki"] = "en.wikipedia.org" in w
rows.sort(key=lambda r: (-r["wikis"], -int(r["enwiki"]), -(r["minutes"] >= 40), r["year"] or 9999))
json.dump(rows, open(ROOT / "scripts" / "film-batch2.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)

gb = lambda L: sum(r["size"] or 0 for r in L) / 1e9
top = rows[:BATCH]
lines = [
    "# Candidate films, batch 2 (for review)",
    "",
    "All are 1080p-class copies on Wikimedia Commons, either released in 1930 or earlier (public domain in the US),",
    "on Wikipedia's list of US public-domain films, or under CC BY / CC BY-SA. Ranked by how many Wikipedia editions",
    "use the film's file. Nothing has been downloaded.",
    "",
    f"* **Top {len(top)}:** {gb(top):.0f} GB to download",
    f"* **All {len(rows)}:** {gb(rows):.0f} GB to download",
    "",
    "| # | Film | Year | Basis | Licence | Resolution | Length | Size | Wikipedias |",
    "|---|---|---|---|---|---|---|---|---|",
]
for i, r in enumerate(rows, 1):
    lines.append(f"| {i} | [{r['title']}]({r['page']}) | {r['year'] or ''} | {r['rule']} | {r['license']} | {r['w']}×{r['h']} | {r['minutes']} min | {(r['size'] or 0) / 1e9:.2f} GB | {r['wikis']} |")
    if i == len(top):
        lines.append(f"| | **— end of top {len(top)} —** | | | | | | | |")
open(ROOT / "FILM-CANDIDATES.md", "w", encoding="utf-8").write("\n".join(lines) + "\n")
print(f"{len(rows)} films, {gb(rows):.0f} GB; top {len(top)}: {gb(top):.0f} GB")
for r in top[:60]:
    print(f"{r['wikis']:>3} | {r['year'] or '----'} | {r['title'][:44]:44} | {r['minutes']:>3}m | {(r['size'] or 0) / 1e9:5.2f}GB")
