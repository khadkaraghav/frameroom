# Frameroom

A self-hosted library of cinematic stills you can search by description, shot type, lighting, location, colour, aspect ratio and credits, then collect into decks for mood boards and shot lists. Its library is 16,489 frames from 478 public-domain and Creative Commons films.

## Run it

```powershell
npm install
npm run dev
```

Open http://localhost:5180. The library lives in `data/`: the database is `data/frameroom.db` and the images are in `data/uploads/`. Frames added without a palette get their colours read in the browser on the next visit (the "Analyzing colors" pill in the header).

For a production build:

```powershell
npm run build
npm start
```

Use the `PORT` environment variable to change the port. The server only listens on `127.0.0.1`.

## What it does

| Area | Features |
| --- | --- |
| **Discover** | Rotating hero, plain-language search, image search, recently added, trending titles, trending colours, a featured title, and top tags (searches, directors, cinematographers, locations, lighting) |
| **Weddings / Movies** | The library is split in two, with links in the header, cards on Discover and tabs on Shots and Titles (`?lib=weddings` or `?lib=movies`). A title of type Wedding Film goes under Weddings; every other type goes under Movies. |
| **Shots** | Justified grid with S/M/L thumbnails, infinite scroll, 20 filter categories with live counts (OR within a category, AND across categories), searchable filter list, colour filter with distance and proportion-of-frame sliders, six sort orders, group by title, multi-select into decks, slideshow. Every filter state is in the URL, so you can bookmark or share it. |
| **Shot detail** | Full-size frame, palette (click a swatch to search by that colour), credits, full tag table (click any tag to filter), similar shots, more from the same title, add/remove decks, full screen, copy link, edit tags, delete. Arrow keys step through the current results. |
| **Image search** | Drop a reference image. Its palette, brightness and contrast are matched against the library. |
| **Titles** | Grid and list views, search, type filter, six sorts. Title pages show credits, synopsis, a slideshow and all of the title's shots. You can edit or delete titles. |
| **Decks** | Create, rename, duplicate and delete decks. Drag to reorder, add a caption per shot, present full screen, and export to PDF (1/2/4/6 per page, titles, captions, page numbers, link, light mode). |
| **Prompts** | "Copy as prompt" in the shot view turns a frame into a text prompt for Higgsfield or any image or video generator. **Full shot** describes the frame; **Look only** keeps the camera, composition, lighting, colour palette (with hex codes), aspect ratio and film era, with a `[your subject]` placeholder. The text is editable before copying. "Copy prompts" on a deck, or in select mode in Shots, copies numbered prompts for every shot, with deck captions as notes. Prompts come from the tags and palette (`shared/prompt.js`) and never include film titles. |
| **Add frames** | Drop stills, which are colour-analysed in the browser. Pick or create a title (types include Wedding Film), select a batch and tap tags once to apply them to every selected frame, then import. |

Search understands phrases ("golden hour", "close up", "black and white"), simple word forms (snowy → snow, walking → walk), synonyms (woman → bride, party → sparkler/celebration) and number words ("two people").

## How it is built

- `server/`: Express plus Node's built-in SQLite (`node:sqlite`, so no native build step). `engine.js` keeps an in-memory index for text scoring, faceted counts, colour coverage and similarity. `api.js` provides the REST API. Uploaded files go to `data/uploads/`.
- `shared/`: colour science (Lab, ΔE, k-means palette extraction, image stats, derived tags) and the tag taxonomy, used by both server and browser.
- `src/`: React 18 + React Router single-page app, served by Vite middleware in dev.

### Tags

- **Hand-applied:** shot type, camera angle, lens size, composition, lighting, light source, time of day, interior/exterior, location, weather and atmosphere, number of people, keywords.
- **Computed from pixels:** colour tone (warm, cool, neutral, saturated, desaturated, black & white), exposure key (high, mid, low) and aspect ratio. Thresholds are calibrated on graded stills.
- **Inherited from the title:** media type, genre, decade, title, director, cinematographer.

Frameroom is a single-user local app: there are no accounts, billing or sharing permissions.

## Film library

The library holds frames from 478 films you can legally reuse. Most are films released in 1930 or earlier, which are public domain in the US. The rest are later films on Wikipedia's list of US public-domain films, plus Blender Foundation open movies under CC BY or CC BY-SA. [FILM-SOURCES.md](FILM-SOURCES.md) lists each source file, its licence and its size. `scripts/film-excluded.json` lists the films left out on purpose, with the reason for each: adult or exploitation content, blackface, graphic gore, or broken source files. Every frame shows its film, timecode, licence and a link to the source. Credit the Creative Commons films (CC BY and CC BY-SA) wherever you show their frames. If you edit a *Cosmos Laundromat* (CC BY-SA) frame and share the result, share it under the same licence.

The pipeline is three scripts, each safe to re-run:

```powershell
python scripts/extract_frames.py
python scripts/select_tag.py
node scripts/import-frames.js
```

1. `extract_frames.py` downloads each film once, takes about 40 to 160 evenly spaced candidate frames, then deletes the film. It uses Wikimedia's 1080p copy when one exists, falls back to the original if that copy is truncated, and paces downloads to respect Wikimedia's rate limits.
2. `select_tag.py` runs on the GPU. It crops black bars, drops black frames, fades, title cards, near-duplicates and anything a nudity screen flags, then keeps about 40 varied frames per feature. It writes a description with BLIP-2 and tags each frame with CLIP plus face detection. `run_tagger.py` runs it in watch mode alongside step 1 and restarts it if it crashes.
3. `import-frames.js` copies the frames into the library with their palette, credits and timecode, then corrects people counts from the captions. Restart the server afterwards.

Working files go to `data/frame-work/`, which was deleted after the import. The scripts rebuild it if you run them again.

Other scripts:

- `screen_library.py` re-runs the nudity screen over the whole library (`--apply` removes flagged frames).
- `film_metadata.py`, `batch2_metadata.py` and `fill_credits.py` pull credits, English titles and short descriptions from Wikidata.
- `find_more_films.py` and `rank_candidates.py` find and rank more legally reusable films.

The one-line synopses for the first 34 films were written for Frameroom; the rest are Wikidata descriptions. Automatic tags are marked `auto-tagged`. Check them with Edit tags in the shot view.

The dev server ignores `data/` in its file watcher (see `vite.config.js`); watching tens of thousands of images made every request take seconds.

## Wedding films

`import_wedding.py` pulls frames from your own wedding work and sorts them into six shot types: Couple, Bride & Groom, Bride Solo, Bride Details, Groom Solo and Groom Details. They appear under the **Wedding Shot** filter.

```powershell
python scripts/import_wedding.py "D:\Exports\Bride & Groom Wedding Highlight.mp4"
node scripts/import-frames.js --dir data/wedding-work/final
```

- **Finished film:** give it the video file. It finds the cuts, tries two frames per shot, and takes the woman and man seen in the most shots as the couple.
- **Raw footage:** give it a client folder laid out as `<client>/<event>/<camera>/`. S-Log3 clips get a Rec.709 LUT. Put `faces/bride.jpg` and `faces/groom.jpg` in the client folder so it can recognise the couple.
- **Lighting:** frames with a strong colour cast, murky exposure or smoky club light are dropped. Flat light isn't detected, and some objects and relatives are still mislabelled, so check the frames in `data/wedding-work/final` before importing.

Needs an NVIDIA GPU, ffmpeg, `insightface` and `onnxruntime-gpu`. Footage is only read, and all frames stay in `data/`, which is not in git.

## Demo content

A brand-new, empty database is seeded with 12 fictional demo titles (105 Unsplash photos via Lorem Picsum) so there is something to browse. The demo has been removed from this library, and a `demo_removed` setting in the database stops it from coming back.

The `data` folder is not in git, so back it up with your own files. Deleting it removes the film library and every frame you uploaded. Rebuild the film library with the three pipeline scripts above.
