"""Resolve each approved batch-2 film to its Wikidata item, then take its English title, year, director,
cinematographer, genres and one-line description (Wikidata is CC0). Metadata lookups only.

Link order: the Commons file's "digital representation of" (P6243) or "depicts" (P180) statement,
then the English Wikipedia article that uses the file. A match is accepted only if the item looks like a film
and its release year is within two years of the file's year.

Reads scripts/film-batch2.json. Appends new films to scripts/film-sources.json and scripts/film-metadata.json,
then rewrites FILM-SOURCES.md.
"""
import json
import pathlib
import re
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
UA = {"User-Agent": "FrameroomResearch/1.0 (personal reference library; paced metadata lookups)"}
COMMONS = "https://commons.wikimedia.org/w/api.php?"
WIKIDATA = "https://www.wikidata.org/w/api.php?"
ENWIKI = "https://en.wikipedia.org/w/api.php?"
FILM_CLASSES = {"Q11424", "Q24862", "Q226730", "Q202866", "Q93204", "Q17123180", "Q506240", "Q24869", "Q20650540", "Q229390", "Q1054574", "Q130232", "Q157394", "Q1135802", "Q842256"}


def get(base, params):
    url = base + urllib.parse.urlencode({**params, "format": "json"})
    for attempt in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                out = json.load(r)
            time.sleep(1.0)
            return out
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 30 * (attempt + 1)
            print(f"  rate limited, waiting {wait}s", flush=True)
            time.sleep(wait)
    raise RuntimeError("rate limited")


def chunks(seq, n):
    seq = list(seq)
    for i in range(0, len(seq), n):
        yield seq[i : i + n]


def claim_ids(ent, prop):
    claims = ent.get("claims") or ent.get("statements") or {}
    if not isinstance(claims, dict):  # Commons returns [] for files with no structured data
        return []
    out = []
    for c in claims.get(prop, []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and v.get("id"):
            out.append(v["id"])
    return out


def year_of(ent):
    for c in ent.get("claims", {}).get("P577", []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value", {})
        m = re.match(r"[+-]?(\d{4})", v.get("time", ""))
        if m:
            return int(m.group(1))
    return None


def main():
    batch = json.load(open(ROOT / "scripts" / "film-batch2.json", encoding="utf-8"))
    files = [r["name"] for r in batch]

    # 1) Commons page ids -> MediaInfo statements.
    pageid = {}
    for ch in chunks(files, 40):
        d = get(COMMONS, {"action": "query", "titles": "|".join(ch), "prop": "info"})
        norm = {n["to"]: n["from"] for n in d["query"].get("normalized", [])}
        for p in d["query"]["pages"].values():
            if "pageid" in p:
                pageid[norm.get(p["title"], p["title"])] = p["pageid"]
    qid = {}
    mids = {f"M{v}": k for k, v in pageid.items()}
    for ch in chunks(mids, 40):
        d = get(COMMONS, {"action": "wbgetentities", "ids": "|".join(ch), "props": "claims"})
        for mid, ent in d.get("entities", {}).items():
            ids = claim_ids(ent, "P6243") or claim_ids(ent, "P180")
            if ids:
                qid[mids[mid]] = ids
    print(f"MediaInfo links: {len(qid)}/{len(files)}", flush=True)

    # 2) Fallback: English Wikipedia articles that use the file.
    missing = [f for f in files if f not in qid]
    en_pages = {}
    for ch in chunks(missing, 40):
        params = {"action": "query", "titles": "|".join(ch), "prop": "globalusage", "gulimit": "max", "gunamespace": 0, "guprop": "namespace"}
        while True:
            d = get(COMMONS, params)
            norm = {n["to"]: n["from"] for n in d["query"].get("normalized", [])}
            for p in d["query"]["pages"].values():
                key = norm.get(p["title"], p["title"])
                for u in p.get("globalusage", []):
                    if u["wiki"] == "en.wikipedia.org":
                        en_pages.setdefault(key, []).append(u["title"])
            if "continue" not in d:
                break
            params.update(d["continue"])
    titles = {t for ts in en_pages.values() for t in ts}
    page_qid = {}
    for ch in chunks(titles, 45):
        d = get(ENWIKI, {"action": "query", "titles": "|".join(ch), "prop": "pageprops", "ppprop": "wikibase_item", "redirects": 1})
        alias = {m["from"]: m["to"] for k in ("normalized", "redirects") for m in d["query"].get(k, [])}
        got = {p["title"]: p.get("pageprops", {}).get("wikibase_item") for p in d["query"]["pages"].values()}
        for t in ch:
            tt = t
            while tt in alias:
                tt = alias[tt]
            if got.get(tt):
                page_qid[t] = got[tt]
    for f, ts in en_pages.items():
        qid[f] = [page_qid[t] for t in ts if t in page_qid]
    print(f"with English Wikipedia fallback: {sum(1 for v in qid.values() if v)}/{len(files)}", flush=True)

    # 3) Wikidata entities: validate and collect credits.
    all_q = {q for v in qid.values() for q in v}
    ents = {}
    for ch in chunks(all_q, 45):
        ents.update(get(WIKIDATA, {"action": "wbgetentities", "ids": "|".join(ch), "props": "claims|labels|descriptions", "languages": "en"}).get("entities", {}))
    chosen = {}
    for r in batch:
        for q in qid.get(r["name"], []):
            e = ents.get(q, {})
            is_film = bool(set(claim_ids(e, "P31")) & FILM_CLASSES) or bool(claim_ids(e, "P57"))
            y = year_of(e)
            if is_film and (not r["year"] or not y or abs(y - r["year"]) <= 2):
                chosen[r["name"]] = q
                break
    refs = {x for q in chosen.values() for p in ("P57", "P344", "P136") for x in claim_ids(ents[q], p)}
    labels = {}
    for ch in chunks(refs, 45):
        for k, v in get(WIKIDATA, {"action": "wbgetentities", "ids": "|".join(ch), "props": "labels", "languages": "en"}).get("entities", {}).items():
            labels[k] = v.get("labels", {}).get("en", {}).get("value", "")
    print(f"validated film items: {len(chosen)}/{len(files)}", flush=True)

    # 4) Merge into the approved source list and metadata.
    sources_path = ROOT / "scripts" / "film-sources.json"
    meta_path = ROOT / "scripts" / "film-metadata.json"
    sources = json.load(open(sources_path, encoding="utf-8"))
    meta = json.load(open(meta_path, encoding="utf-8"))
    have_files = {s["file"] for s in sources}
    added = 0
    for r in batch:
        fname = r["name"][5:]
        if fname in have_files:
            continue
        q = chosen.get(r["name"])
        e = ents.get(q, {}) if q else {}
        title = (e.get("labels", {}).get("en", {}).get("value") or r["title"]).strip()
        year = r["year"] or year_of(e) or 0
        names = lambda p: [labels[x] for x in claim_ids(e, p) if labels.get(x)]
        genres = []
        for g in names("P136"):
            g = re.sub(r"\s+(film|movie)$", "", g).strip()
            g = g[:1].upper() + g[1:]
            if g and g not in genres and len(g) < 28:
                genres.append(g)
        if r["minutes"] < 40 and "Short" not in genres:
            genres.append("Short")
        desc = e.get("descriptions", {}).get("en", {}).get("value", "")
        sources.append({"title": title, "year": year, "source": "Wikimedia Commons", "file": fname, "page": r["page"], "url": r["url"],
                        "width": r["w"], "height": r["h"], "minutes": r["minutes"], "bytes": r["size"], "license": r["license"], "batch": 2})
        meta[f"{title} ({year})"] = {
            "wikidata": q,
            "wikipedia": "",
            "director": ", ".join(names("P57")[:2]),
            "cinematographer": ", ".join(names("P344")[:2]),
            "genres": genres[:3],
            "synopsis": (desc[:1].upper() + desc[1:] + ".") if desc else "",
        }
        added += 1
    json.dump(sources, open(sources_path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    json.dump(meta, open(meta_path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)

    tot = sum(s["bytes"] or 0 for s in sources)
    lines = ["# Film sources for Frameroom", "", "Frames are pulled from these files; each film is downloaded once, then deleted.", "",
             "| # | Film | Year | Licence | Source file | Resolution | Length | File size |", "|---|---|---|---|---|---|---|---|"]
    for i, s in enumerate(sorted(sources, key=lambda s: (s["year"] or 9999, s["title"])), 1):
        lines.append(f"| {i} | {s['title']} | {s['year'] or ''} | {s['license']} | [{s['file']}]({s['page']}) | {s['width']}×{s['height']} | {s['minutes']} min | {(s['bytes'] or 0) / 1e9:.2f} GB |")
    lines += ["", f"**{len(sources)} films. Combined file size {tot / 1e9:.0f} GB.**"]
    open(ROOT / "FILM-SOURCES.md", "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print(f"added {added} films; the approved list now has {len(sources)}", flush=True)


if __name__ == "__main__":
    main()
