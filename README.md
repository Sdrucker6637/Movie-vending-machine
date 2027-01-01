# Movie-vending-machine
## Credits

Some of the machine's hidden reactions include very short audio excerpts from films the Blender Foundation released under Creative Commons Attribution licences. Full attribution, licence and source for every excerpt are listed in `tools/clip-sources.json`.

## My Cinema (Letterboxd)

`cinema/` is a second section of the site built from the Letterboxd account in `cinema/config.json`: statistics, a taste profile, recommendations, achievements and a few Easter eggs.

**Setup (once)**
1. Add a free TMDB API key as a repository secret named `TMDB_API_KEY` (Settings → Secrets and variables → Actions). A v4 read token works too, as `TMDB_READ_TOKEN`.
2. With `.github/workflows/cinema-sync.yml` on `main`, the sync job runs every 6 hours on GitHub's servers. Run it once by hand (Actions → My Cinema sync → Run workflow) to create the `cinema-data` branch.
3. Import the full history once: Letterboxd → Settings → Data → Export your data, then in My Cinema → Box Office choose the ZIP. The page keeps only the diary/ratings/reviews/watched/watchlist/likes files (never `profile.csv`). Either save a fine-grained GitHub token (this repo only; Actions + Contents read/write) to send it directly, or download the bundle and upload it to the `import/` folder of the `cinema-data` branch.

**How it works**: the RSS feed (`letterboxd.com/<user>/rss/`) brings in new diary entries, ratings, reviews and edits; the sync job dedupes them against the imported history, matches films to TMDB, caches metadata and gathers recommendation candidates, then commits JSON to the `cinema-data` branch. The page reads that branch; likes/dislikes, the in-app watchlist and the Hall of Fame are stored in the browser.

**Personalization**
- *Based on My Favorites* compares every candidate with your actual favourites - Hall of Fame films first, then films rated well above your average and liked films, weighted towards recent watches - on themes (TMDB keywords), genres, director, writers, cast, tone, era, language and series (`cinema/lib/similarity.js`). Each favourite can anchor at most two picks, one film per director, and same-director/same-series picks are capped at a third of the list.
- *Director / Actor Discovery* recommend people you've seen at most one film by, using only Director credits or top-billed cast credits respectively (`cinema/lib/discover.js`). The sync job adds TMDB photos, short bios and role-specific filmographies to `people.json`.
- Lists remember what they showed on earlier days on this device (`cinema/lib/fatigue.js`): stable within a day, moving on from the next.
- The taste profile and picks are recalculated only when their inputs change: a hash of the synced data and a hash of this device's Hall of Fame / 👍👎 / watched / watchlist (`cinema/lib/refresh.js`). An open page checks `status.json` every few minutes and on returning to the tab, and reloads only when a sync produced something new. Each successful sync writes `taste.json`. A failed sync, or data that looks incomplete, keeps the last good profile; this device also keeps its own last good snapshot for offline use.

**Wrapped**: `#wrapped` lists every year with at least five dated diary entries, and `#wrapped/2026` plays that year as a tap-through story. The numbers come from `cinema/lib/wrapped.js`, the cards from `cinema/ui/wrapped.js`. Everything is worked out live from the synced diary, so a film logged late still counts; the current year appears in December.

Tests: `node --test 'tools/cinema/test/*.test.mjs'`. Local sync: `node tools/cinema/sync.mjs --data <dir> [--import export.zip]`.
