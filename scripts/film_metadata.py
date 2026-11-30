"""Fetch director, cinematographer and genre credits for each film from Wikidata (CC0 facts).

Writes scripts/film-metadata.json. Synopses are one-line summaries written for Frameroom, not copied text.
"""
import json
import pathlib
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
UA = {"User-Agent": "FrameroomMetadata/1.0 (personal reference library)"}

FILMS = {
    "The Kid": ("The Kid (1921 film)", "A tramp takes in an abandoned baby and raises him as a small partner in his schemes."),
    "Nosferatu": ("Nosferatu", "An estate agent travels to a remote castle to close a sale with a count who turns out to be a vampire."),
    "Safety Last!": ("Safety Last!", "A department-store clerk agrees to climb the outside of a tall building to win a publicity prize."),
    "Sherlock Jr.": ("Sherlock Jr.", "A cinema projectionist who dreams of being a detective walks into the film he is screening."),
    "Battleship Potemkin": ("Battleship Potemkin", "Sailors mutiny against their officers, and the port city rises up with them."),
    "The Phantom of the Opera": ("The Phantom of the Opera (1925 film)", "A masked figure haunting the Paris opera house becomes obsessed with a young soprano."),
    "The General": ("The General (1926 film)", "A Southern railway engineer chases the Union spies who stole his locomotive."),
    "Sunrise": ("Sunrise: A Song of Two Humans", "A farmer tempted to drown his wife instead falls back in love with her during a day in the city."),
    "Gulliver's Travels": ("Gulliver's Travels (1939 film)", "A shipwrecked sailor washes ashore in a kingdom of tiny people on the edge of war."),
    "His Girl Friday": ("His Girl Friday", "A newspaper editor schemes to stop his star reporter, who is also his ex-wife, from remarrying."),
    "Meet John Doe": ("Meet John Doe", "A fired reporter invents a man who threatens a protest suicide, then hires a drifter to play him."),
    "Penny Serenade": ("Penny Serenade", "A couple on the edge of separating relive their marriage through a stack of old records."),
    "Detour": ("Detour (1945 film)", "A hitchhiking pianist sinks deeper into crime after a stranger dies in the car he is driving."),
    "Scarlet Street": ("Scarlet Street", "A meek cashier and amateur painter is used by a con woman and her boyfriend."),
    "The Stranger": ("The Stranger (1946 film)", "A war-crimes investigator tracks a fugitive Nazi to a quiet New England town."),
    "Life with Father": ("Life with Father (film)", "A stubborn father rules his New York household while his wife quietly runs it."),
    "Angel and the Badman": ("Angel and the Badman", "A wounded gunfighter is nursed back to health by a Quaker family and starts to change."),
    "Father's Little Dividend": ("Father's Little Dividend", "A father struggles with the news that his newly married daughter is expecting."),
    "Kansas City Confidential": ("Kansas City Confidential", "A delivery driver framed for an armoured-car robbery hunts the men who set him up."),
    "The Hitch-Hiker": ("The Hitch-Hiker", "Two friends on a fishing trip pick up a hitchhiker who turns out to be a killer."),
    "Suddenly": ("Suddenly (1954 film)", "Hired gunmen take over a family home overlooking the station where the President will arrive."),
    "The Little Shop of Horrors": ("The Little Shop of Horrors", "A florist's clumsy assistant raises a plant that feeds on human blood."),
    "Carnival of Souls": ("Carnival of Souls", "After surviving a car crash, a church organist is drawn to an abandoned lakeside pavilion."),
    "Charade": ("Charade (1963 film)", "A widow in Paris is pursued by men who want the fortune her late husband stole."),
    "McLintock!": ("McLintock!", "A cattle baron's estranged wife returns to town wanting a divorce and custody of their daughter."),
    "Elephants Dream": ("Elephants Dream", "Two men wander a vast, shifting machine world that only one of them believes in."),
    "Big Buck Bunny": ("Big Buck Bunny", "A gentle giant rabbit takes comic revenge on three rodents who bully the forest's creatures."),
    "Sintel": ("Sintel", "A young woman crosses a harsh fantasy world searching for the baby dragon she raised."),
    "Tears of Steel": ("Tears of Steel", "In a future Amsterdam overrun by robots, a group of scientists restage a moment from the past to save the world."),
    "Cosmos Laundromat": ("Cosmos Laundromat", "A despairing sheep on a barren island is offered a new life by a mysterious salesman."),
    "Agent 327: Operation Barbershop": ("Agent 327: Operation Barbershop", "A secret agent's visit to a barbershop leads him into a hidden criminal lair."),
    "Spring": ("Spring (2019 film)", "A shepherd girl and her dog face ancient spirits to keep the cycle of the seasons turning."),
    "Sprite Fright": ("Sprite Fright", "Rowdy teenagers on a forest outing anger the tiny mushroom creatures who live there."),
    "Charge": ("Charge (2022 film)", "In a frozen, ruined world, a desperate old man breaks into an energy plant guarded by a deadly robot."),
}
ANIMATED = {"Gulliver's Travels", "Elephants Dream", "Big Buck Bunny", "Sintel", "Cosmos Laundromat", "Agent 327: Operation Barbershop", "Spring", "Sprite Fright", "Charge"}


def get(url):
    for attempt in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 30 * (attempt + 1)
            print(f"  rate limited, waiting {wait}s", flush=True)
            time.sleep(wait)
    raise RuntimeError("still rate limited")


def qids_for(articles):
    """One batched Wikipedia request for every article (follows redirects)."""
    q = urllib.parse.urlencode({"action": "query", "titles": "|".join(articles), "prop": "pageprops", "ppprop": "wikibase_item", "redirects": 1, "format": "json"})
    d = get("https://en.wikipedia.org/w/api.php?" + q)["query"]
    alias = {}
    for k in ("normalized", "redirects"):
        for m in d.get(k, []):
            alias[m["from"]] = m["to"]
    by_title = {p["title"]: p.get("pageprops", {}).get("wikibase_item") for p in d["pages"].values()}
    out = {}
    for a in articles:
        t = a
        while t in alias:
            t = alias[t]
        out[a] = by_title.get(t)
    return out


def entities(ids, props="claims|labels"):
    out = {}
    ids = list(ids)
    for i in range(0, len(ids), 40):
        q = urllib.parse.urlencode({"action": "wbgetentities", "ids": "|".join(ids[i : i + 40]), "props": props, "languages": "en", "format": "json"})
        out.update(get("https://www.wikidata.org/w/api.php?" + q)["entities"])
        time.sleep(0.5)
    return out


def claim_ids(ent, prop):
    return [c["mainsnak"]["datavalue"]["value"]["id"] for c in ent.get("claims", {}).get(prop, []) if c["mainsnak"].get("datavalue")]


def main():
    by_article = qids_for([a for a, _ in FILMS.values()])
    qids = {title: by_article.get(article) for title, (article, _) in FILMS.items()}
    ents = entities([q for q in qids.values() if q])
    refs = set()
    for q in qids.values():
        if q and q in ents:
            for p in ("P57", "P344", "P136"):
                refs.update(claim_ids(ents[q], p))
    labels = {k: v.get("labels", {}).get("en", {}).get("value", "") for k, v in entities(refs, "labels").items()}

    out = {}
    for title, (article, synopsis) in FILMS.items():
        q = qids.get(title)
        e = ents.get(q, {}) if q else {}
        names = lambda p: [labels.get(x, "") for x in claim_ids(e, p) if labels.get(x)]
        genres = []
        for g in names("P136"):
            g = g.replace(" film", "").replace(" movie", "").strip()
            g = g[:1].upper() + g[1:]
            if g and g not in genres and len(g) < 28:
                genres.append(g)
        if title in ANIMATED and "Animation" not in genres:
            genres.insert(0, "Animation")
        out[title] = {
            "wikidata": q,
            "wikipedia": "https://en.wikipedia.org/wiki/" + urllib.parse.quote(article.replace(" ", "_")),
            "director": ", ".join(names("P57")[:2]),
            "cinematographer": ", ".join(names("P344")[:2]),
            "genres": genres[:3],
            "synopsis": synopsis,
        }
        print(f"{title:34} {q or '-':10} dir: {out[title]['director'][:34]:34} dp: {out[title]['cinematographer'][:30]:30} {out[title]['genres']}")
    json.dump(out, open(ROOT / "scripts" / "film-metadata.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()
