"""Second pass for films with no credits: search Wikidata by title, accept only a film item from the same year (±1),
then fill director, cinematographer, genres and description into scripts/film-metadata.json and into titles already
in the library. Metadata lookups only. Restart the Frameroom server afterwards.
"""
import json
import pathlib
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
ROOT = pathlib.Path(__file__).resolve().parents[1]
UA = {"User-Agent": "FrameroomResearch/1.0 (personal reference library; paced metadata lookups)"}
WD = "https://www.wikidata.org/w/api.php?"
FILM_CLASSES = {"Q11424", "Q24862", "Q226730", "Q202866", "Q93204", "Q17123180", "Q506240", "Q24869", "Q20650540", "Q229390", "Q1054574", "Q130232", "Q157394", "Q1135802", "Q842256"}


def get(params):
    url = WD + urllib.parse.urlencode({**params, "format": "json"})
    for attempt in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                out = json.load(r)
            time.sleep(0.8)
            return out
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(int(e.headers.get("Retry-After") or 0) or 30 * (attempt + 1))
    raise RuntimeError("rate limited")


def ids(ent, prop):
    out = []
    for c in (ent.get("claims") or {}).get(prop, []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and v.get("id"):
            out.append(v["id"])
    return out


def year_of(ent):
    for c in (ent.get("claims") or {}).get("P577", []):
        m = re.match(r"[+-]?(\d{4})", c.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("time", ""))
        if m:
            return int(m.group(1))


S = json.load(open(ROOT / "scripts" / "film-sources.json", encoding="utf-8"))
M = json.load(open(ROOT / "scripts" / "film-metadata.json", encoding="utf-8"))
todo = [s for s in S if s.get("batch") == 2 and not (M.get(f"{s['title']} ({s['year']})") or {}).get("director")]
print(f"{len(todo)} films without credits")

found = {}
for s in todo:
    q = re.sub(r"[.\s]+$", "", s["title"])
    cands = []
    for lang in ("en", "de", "fr", "ru", "it", "sv", "fi", "nl", "es"):
        try:
            hits = get({"action": "wbsearchentities", "search": q, "language": lang, "uselang": "en", "type": "item", "limit": 10}).get("search", [])
        except Exception:
            hits = []
        cands += [h["id"] for h in hits if h["id"] not in cands]
        if lang == "en" and hits:
            break
    if not cands:
        continue
    ents = get({"action": "wbgetentities", "ids": "|".join(cands[:40]), "props": "claims|labels|descriptions", "languages": "en"}).get("entities", {})
    for qid in cands:
        e = ents.get(qid, {})
        film = bool(set(ids(e, "P31")) & FILM_CLASSES)
        y = year_of(e)
        if film and y and abs(y - s["year"]) <= 1:
            found[f"{s['title']} ({s['year']})"] = (qid, e)
            break

refs = {x for _, e in found.values() for p in ("P57", "P344", "P136") for x in ids(e, p)}
labels = {}
refs = list(refs)
for i in range(0, len(refs), 45):
    for k, v in get({"action": "wbgetentities", "ids": "|".join(refs[i : i + 45]), "props": "labels", "languages": "en"}).get("entities", {}).items():
        labels[k] = v.get("labels", {}).get("en", {}).get("value", "")

db = sqlite3.connect(ROOT / "data" / "frameroom.db")
updated_db = 0
for key, (qid, e) in found.items():
    names = lambda p: [labels[x] for x in ids(e, p) if labels.get(x)]
    m = M.setdefault(key, {})
    genres = []
    for g in names("P136") + m.get("genres", []):
        g = re.sub(r"\s+(film|movie)$", "", g).strip()
        g = g[:1].upper() + g[1:]
        if g and g not in genres and len(g) < 28:
            genres.append(g)
    desc = e.get("descriptions", {}).get("en", {}).get("value", "")
    m.update({
        "wikidata": qid,
        "director": ", ".join(names("P57")[:2]),
        "cinematographer": ", ".join(names("P344")[:2]),
        "genres": genres[:3],
        "synopsis": m.get("synopsis") or ((desc[:1].upper() + desc[1:] + ".") if desc else ""),
    })
    title, year = key.rsplit(" (", 1)
    year = int(year[:-1])
    cur = db.execute(
        "UPDATE titles SET director = ?, cinematographer = ?, genres = ?, synopsis = CASE WHEN synopsis = '' OR synopsis IS NULL THEN ? ELSE synopsis END, "
        "link = CASE WHEN link = '' OR link IS NULL THEN ? ELSE link END WHERE name = ? AND year = ? AND (director = '' OR director IS NULL)",
        (m["director"], m["cinematographer"], json.dumps(m["genres"]), m["synopsis"], f"https://www.wikidata.org/wiki/{qid}", title, year),
    )
    updated_db += cur.rowcount
    print(f"  {key[:44]:44} {qid:10} dir: {m['director'][:30]:30} dp: {m['cinematographer'][:26]}")
db.commit()
json.dump(M, open(ROOT / "scripts" / "film-metadata.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print(f"credits found for {len(found)} of {len(todo)}; {updated_db} titles already in the library updated")
