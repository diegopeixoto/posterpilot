# Changelog

## [0.17.1](https://github.com/diegopeixoto/posterpilot/compare/v0.17.0...v0.17.1) (2026-12-28)


### Under the hood

* write 0.17.0 release notes ([#155](https://github.com/diegopeixoto/posterpilot/issues/155)) ([e945f26](https://github.com/diegopeixoto/posterpilot/commit/e945f2679df6852d8f4a49164df067c0c3ddf941))

## [0.17.0](https://github.com/diegopeixoto/posterpilot/compare/v0.16.0...v0.17.0) (2026-12-28)

Two editions of the same film can now be told apart. PosterPilot reads the edition Plex stores for a movie and shows it wherever the title appears.

### Features

* **Plex editions on every title.** Plex files each edition of a film (Director's Cut, Theatrical) as its own library item with the same title and year, so there was no telling which one you were changing without going back to Plex. The edition now shows when you hover a title in the library, as a badge on the card on touch screens, under the title on its page, and in its name on the Staged and Replaced pages, as in "Blade Runner (1982, Final Cut)". Titles without an edition look as before, and Jellyfin and Emby report none. Suggested by [zapp1](https://github.com/zapp1) in [#153](https://github.com/diegopeixoto/posterpilot/issues/153). ([#154](https://github.com/diegopeixoto/posterpilot/pull/154))

### Under the hood

* The 0.16.0 release notes were written into `CHANGELOG.md`. ([#151](https://github.com/diegopeixoto/posterpilot/pull/151))

### Upgrading

* One database migration adds a column for the edition; it runs on start. Rolling back to 0.16.0 is safe, since the older version ignores the column.
* Editions appear after the next sync of each Plex library.
* Editions were not tried against a live Plex server before release. Reports are welcome.

## [0.16.0](https://github.com/diegopeixoto/posterpilot/compare/v0.15.0...v0.16.0) (2026-12-26)

Logging in with a password works again. Suggestions now follow one creator across a title and its franchise and say why each poster is offered, ThePosterDB brings every page and season posters, and picks can be staged and applied together. Most of this release was written by [@SaxxyToo](https://github.com/SaxxyToo) in their fork and brought over here.

### Features

* **Suggestions that match.** Automatic selection and Review now follow one creator's set: what is already picked for the title, then the style its franchise shares, then the set that covers most of it. A title's page opens with **Posters worth a look** and **Backdrops worth a look**, short lists where each image carries the reason it is there: it matches the franchise, it is by a favourite creator, by a creator you applied before, or the most liked. Backdrops follow the picked poster's creator, and a switch puts the ones with the title on them first (`PREFER_TITLED_BACKDROPS`). ([#149](https://github.com/diegopeixoto/posterpilot/pull/149), [#150](https://github.com/diegopeixoto/posterpilot/pull/150))
* **Favourite creators.** Star a creator in Settings, or with the star beside their name on any set, and suggestions prefer their work unless that would break up a matching franchise. ([#149](https://github.com/diegopeixoto/posterpilot/pull/149), [#150](https://github.com/diegopeixoto/posterpilot/pull/150))
* **Matching posters, across a franchise.** A new page under Collections lists franchises and shows where one creator's posters would match better than what is applied, and applies the matching set in one go. A failed apply can be retried from the same card. ([#149](https://github.com/diegopeixoto/posterpilot/pull/149))
* **Stage now, apply later.** A **Stage** button on a title's page keeps its picks for later, and the new **Staged** page lists every title with picks waiting and applies the ticked ones together. The navigation shows how many are waiting. ([#150](https://github.com/diegopeixoto/posterpilot/pull/150))
* **Replaced artwork, in one place.** The dashboard says when your media server shows something other than what PosterPilot applied, and a new page re-applies the affected titles together or keeps what is showing. ([#149](https://github.com/diegopeixoto/posterpilot/pull/149))
* **ThePosterDB: every page, season posters and the full-size file.** Only the first 24 posters of a title were read, with no season posters. A title's page now reads up to eight pages, and for shows the season posters too, Specials included. A library-wide search still reads one page per title, and requests to the site stay a second apart. With a ThePosterDB account configured, applying a poster downloads the full-size file instead of the 500×750 preview; if that download fails the preview is used and the job says so. ([#147](https://github.com/diegopeixoto/posterpilot/pull/147), [#149](https://github.com/diegopeixoto/posterpilot/pull/149))
* **Covers ready for new titles.** When a sync adds a title, PosterPilot searches for its covers so they are waiting in Review. Nothing is picked or applied, and the first sync of a library is left alone (`DISCOVER_NEW_TITLES`, on by default). On Jellyfin, the Webhook plugin can ask for that sync the moment something is added; the address is in Settings. ([#149](https://github.com/diegopeixoto/posterpilot/pull/149))
* **Jellyfin's own image picker can list PosterPilot's artwork.** With the separate [PosterPilot plugin for Jellyfin](https://github.com/SaxxyToo/jellyfin-plugin-posterpilot), maintained by SaxxyToo, **Edit images** in Jellyfin offers the MediUX and ThePosterDB artwork PosterPilot found. Settings has the address and token the plugin asks for, shown only for a Jellyfin server. ([#149](https://github.com/diegopeixoto/posterpilot/pull/149))

### Bug Fixes

* **The login page loads again with password protection on.** Since 0.13.0, turning on a password sent every visitor without a session to `/login`, which itself redirected to `/login` until the browser gave up, so nobody could sign in. Automation webhooks were caught by the same redirect. The login page, its assets and the token-protected webhooks are reachable again, and an API address ending in a file extension is always treated as an API call. ([#146](https://github.com/diegopeixoto/posterpilot/pull/146))
* **Jellyfin no longer reports your own uploads as replaced.** Jellyfin can re-encode an image it receives, so the file it serves never matched the one PosterPilot sent, and coverage said someone else had changed the artwork. Such uploads are now compared with what the server returned right after the upload. ([#148](https://github.com/diegopeixoto/posterpilot/pull/148))
* **A warning when a Jellyfin library does not keep artwork with the media.** With "Save artwork into media folders" off, an older image file next to the media can win on the next refresh and undo an apply. The dashboard now names the libraries where that can happen. ([#148](https://github.com/diegopeixoto/posterpilot/pull/148))

### Under the hood

* The 0.15.0 release notes were written into `CHANGELOG.md`. ([#144](https://github.com/diegopeixoto/posterpilot/pull/144))

### Upgrading

* No database migration. Rolling back to 0.15.0 is safe.
* If password protection locked you out on 0.13.0 to 0.15.0, upgrading is enough; no setting needs to change.
* `DISCOVER_NEW_TITLES` is on by default, so a sync that adds titles also searches for their covers. Set it to `false` to keep syncs as they were.
* The Jellyfin features in this release were not tried against a live Jellyfin server before release. Reports are welcome.

### Contributors

* [@SaxxyToo](https://github.com/SaxxyToo) wrote nearly everything in this release in their fork: the matching suggestions, favourite creators, the shortlists, the Staged, Matching and Replaced pages, the ThePosterDB work, the Jellyfin corrections, the webhook and the picker plugin. Their fork is also where the login loop was found. [#146](https://github.com/diegopeixoto/posterpilot/pull/146) to [#150](https://github.com/diegopeixoto/posterpilot/pull/150) carry that work with their authorship.

## [0.15.0](https://github.com/diegopeixoto/posterpilot/compare/v0.14.1...v0.15.0) (2026-12-25)

The Christmas update. Diego and family wish you a Merry Christmas! This release brings a new way to browse artwork on every title, a Christmas theme with light snow that you can borrow until 30 December, and faster, more polite MediUX discovery.

### Features

* **A new artwork browser on every title.** The item page used to list artwork as a tree of provider, set and season sections that each had to be opened by hand. It now has one tab per kind of artwork: **Sets**, **Posters**, **Backdrops** and, for shows, **Seasons** and **Title cards**, each with a count. Sets are cards with a mosaic of the set, its creator, its provider and what it covers; **Open** lays a set out with each season's poster beside its episodes. The other tabs put every image of that kind in one grid across sets and providers, and source chips narrow everything to one provider. Staging, the apply bar, the enlarged preview, the language picker and undo work as before. The layout takes its cues from mediux.io and from [AURA](https://github.com/mediux-team/AURA), the MediUX team's own app. ([#143](https://github.com/diegopeixoto/posterpilot/pull/143))
* **See the change before you apply it.** Once a poster or backdrop is staged, a **current → new** panel above the tabs shows what is on your server beside what will replace it, and how many images the next apply would write. ([#143](https://github.com/diegopeixoto/posterpilot/pull/143))
* **A Christmas theme, with light snow.** Deep pine, warm white text, a cranberry accent, and small flakes drifting slowly behind the content. The snow never crosses artwork, text or buttons, and stays still if your system asks for reduced motion. It is in Settings → Appearance with the other themes, all year. ([#143](https://github.com/diegopeixoto/posterpilot/pull/143))
* **Borrow the theme for the holidays.** From 1 to 30 December PosterPilot offers the Christmas theme when it opens. Accepting is a loan: your own theme and its colours are not touched, and they come back by themselves on 31 December, or sooner with **Go back to my theme now** in Settings → Appearance. A bar at the top carries the season's greeting and can be closed. ([#143](https://github.com/diegopeixoto/posterpilot/pull/143))
* **MediUX discovery that re-checks instead of re-downloading.** PosterPilot now follows MediUX's guidance for clients. Results it already has are re-validated, and an unchanged answer downloads nothing. A title MediUX does not have is remembered instead of asked for again on every run. When MediUX asks PosterPilot to slow down, every MediUX request waits for as long as it asks, and a long wait is reported as **rate limited** instead of leaving discovery hanging. ([#143](https://github.com/diegopeixoto/posterpilot/pull/143))

### Upgrading

* No database migration. Rolling back to 0.14.1 is safe.
* The item page no longer has collapsible sections, so the open/closed state it kept in the browser is unused.
* `SEASONAL_GREETINGS=false` switches off the December greeting and the theme offer. The Christmas theme stays available in Settings.

## [0.14.1](https://github.com/diegopeixoto/posterpilot/compare/v0.14.0...v0.14.1) (2026-12-25)

MediUX works again after its move to mediux.io. Library syncs no longer eat memory or freeze the server, provider failures stop hiding as "no artwork", and failed jobs say why.

### Bug Fixes

* **MediUX artwork is back.** MediUX moved from mediux.pro to mediux.io, put its pages behind a Cloudflare check and retired its old image server, so every MediUX lookup failed with HTTP 403 (and the run still reported 0 failures). PosterPilot now reads MediUX's official public API instead of scraping its pages, and loads images from `img.mediux.io`. Sets keep their creator, and posters, backdrops, season posters and title cards all come through, now with their size and language. A show costs one request per season, at most three at a time, and results are cached. ([#139](https://github.com/diegopeixoto/posterpilot/pull/139))
* **ThePosterDB keeps each poster's set and creator on more titles.** On titles such as Obi-Wan Kenobi and The Mandalorian, every ThePosterDB poster was grouped under one "Unattributed set", because those titles store their images one folder deeper on ThePosterDB's servers. Those cards are now read like any other. ([#140](https://github.com/diegopeixoto/posterpilot/pull/140))
* **A blocked or broken provider is reported as a failure, not as "no artwork found".** When ThePosterDB or MediUX served a Cloudflare challenge, a failed login or an unreadable page, every title in the run quietly recorded "no artwork", and diagnostics couldn't show the problem. These now record a failed discovery with a specific reason, and a challenge page is never cached. A ThePosterDB login that fails falls back to anonymous scraping, and placeholder-only results count as a failure only when an account is configured. ([#127](https://github.com/diegopeixoto/posterpilot/pull/127))
* **Library syncs no longer grow memory until the container restarts, or freeze the web UI.** Memory climbed through every sync and was never given back, and the UI and `/api/health` stopped answering for seconds at a time, enough to mark the container unhealthy. The causes were in how PosterPilot used SQLite: a database connection leaked per transaction, lock waits blocked the whole server, every commit waited for a disk flush, native query memory was freed too rarely, and a database trigger scanned whole tables on every item a sync touched. All of these are fixed. The Library page also loads faster thanks to a new index. ([#138](https://github.com/diegopeixoto/posterpilot/pull/138))
* **The artwork cache no longer fills the disk.** Whole scraped MediUX and ThePosterDB pages were cached, which grew one install's database to 5 GB in a few days. Only the parsed results are cached now, and cache entries are pruned once they are older than every freshness window: 30 days or your cache TTL, whichever is longer. ([#138](https://github.com/diegopeixoto/posterpilot/pull/138))
* **A failed job tells you why.** Job details now show the stored error text for the job and for each failed item, instead of "The job reported error job_failed". A media server or provider answering HTTP 401/403 is reported as rejected credentials and is no longer retried, since it can't recover by itself. Update the token or API key in Settings. ([#137](https://github.com/diegopeixoto/posterpilot/pull/137))

### Under the hood

* The 0.14.0 release notes were written into `CHANGELOG.md`. ([#129](https://github.com/diegopeixoto/posterpilot/pull/129))

### Upgrading

* Three database migrations run on start. `0014` adds an index, `0016` changes when a scope-check trigger fires, and `0015` deletes the cached HTML pages, so the first start after upgrading can take a little longer on a large cache. The database file shrinks only after a `VACUUM`; until then the freed space is reused. None of them changes your data, and none has a down migration.
* MediUX candidates found before this release point at the retired `api.mediux.pro` image server. Run **Find covers** again on a title, or let the next discovery run, to replace them.
* SQLite now runs with `synchronous = NORMAL`, SQLite's recommended setting in WAL mode. It can't corrupt the database, but a power cut or OS crash (not an app crash) may lose the last few seconds of writes.

### Contributors

* [@boglobsters](https://github.com/boglobsters) found and fixed the memory growth, the freezes and the cache growth on their Unraid server, with measurements for each, in [#131](https://github.com/diegopeixoto/posterpilot/pull/131), [#132](https://github.com/diegopeixoto/posterpilot/pull/132) and [#133](https://github.com/diegopeixoto/posterpilot/pull/133). [#138](https://github.com/diegopeixoto/posterpilot/pull/138) ships that work with their authorship.
* [@SaxxyToo](https://github.com/SaxxyToo) made provider failures visible in [#127](https://github.com/diegopeixoto/posterpilot/pull/127), from seven weeks of outcomes on a live install.
* [@ld693](https://github.com/ld693) reported the MediUX break in [#136](https://github.com/diegopeixoto/posterpilot/issues/136), including that the run still counted 0 failures.
* [@CJRStudio](https://github.com/CJRStudio) reported the unattributed ThePosterDB sets in [#134](https://github.com/diegopeixoto/posterpilot/issues/134), with the titles that reproduced it.

## [0.14.0](https://github.com/diegopeixoto/posterpilot/compare/v0.13.1...v0.14.0) (2026-11-02)

Pick a poster language title by title, keep Jellyfin and Emby from overwriting the artwork you applied, and a tidier library on phones.

### Features

* **Pick an artwork language per title, right in the poster picker.** The language toggle on an item page is now a picker: your saved preference (the default, unchanged), **All languages**, or any language this title's covers are actually tagged in, with a count for each (`Dansk (12)`). The pick filters **Fanart.tv as well as TMDB**; MediUX, ThePosterDB and textless artwork always stay visible. It only lasts for that page and never touches your global setting, and when nothing exists in the picked language the page says so instead of just showing a shorter grid. Languages outside the curated list are now named in their own language instead of a bare code. ([#125](https://github.com/diegopeixoto/posterpilot/pull/125))
* **Jellyfin and Emby can now lock the artwork you apply.** A library refresh that downloads images could replace what PosterPilot had just applied. A new setting, **Lock artwork applied on Jellyfin/Emby** (`JELLYFIN_ITEM_LOCK`, under Settings → Kometa & advanced), sets Jellyfin's `LockData` on apply. It is **off by default** because Jellyfin locks the whole item, not one image: it also stops that item's metadata refreshes and cascades from a show to its seasons and episodes. A "Replace all images" refresh started in Jellyfin still overrides it. ([#126](https://github.com/diegopeixoto/posterpilot/pull/126))
* **A tidier library toolbar, and controls sized for touch.** The library's search, filters, sort, ignore view and artwork coverage now sit in one row, with the selection actions at the far end; on a phone the search takes the full width. On touch screens, standard buttons and form fields are at least 44px tall. On an item page, empty poster and backdrop slots in the apply bar are drawn as outlines, and the custom URL/upload panel no longer covers the apply bar on phones. ([#128](https://github.com/diegopeixoto/posterpilot/pull/128))

### Bug Fixes

* **Plex locks the applied field again.** An earlier rework of the apply pipeline stopped locking the poster or background field after an apply, on every server, so a Plex metadata refresh could put the agent's artwork back. Applying on Plex now locks just the field it changed, as it used to. ([#126](https://github.com/diegopeixoto/posterpilot/pull/126))
* **Undo only unlocks what PosterPilot locked.** PosterPilot now records each lock it takes, and undo releases only those. A lock you set yourself is never cleared, undoing a replacement keeps the earlier PosterPilot artwork it restores locked, and undoing a poster no longer unprotects a backdrop PosterPilot still owns. If locking fails, the artwork change is still recorded as it happened and the failure is logged as a warning. ([#126](https://github.com/diegopeixoto/posterpilot/pull/126))

### Upgrading

* One database migration (`0013`) adds an `artwork_field_locks` table. It only adds a table, so rolling back to 0.13.1 leaves it unused.
* Jellyfin/Emby locking stays off until you turn it on. Applies made before this release have no lock record, so undoing them leaves any lock they set in place.

### Contributors

* [@SaxxyToo](https://github.com/SaxxyToo) asked for Jellyfin/Emby locking in [#121](https://github.com/diegopeixoto/posterpilot/issues/121) and built it in [#122](https://github.com/diegopeixoto/posterpilot/pull/122), which [#126](https://github.com/diegopeixoto/posterpilot/pull/126) carries forward with their authorship. The Jellyfin research is theirs, and so is the catch that applies had stopped locking fields on Plex too.
* [@LoveMyslf-1](https://github.com/LoveMyslf-1) asked for the per-title language picker in [#124](https://github.com/diegopeixoto/posterpilot/issues/124), down to Fanart.tv support and an explicit empty state, which is how it shipped.

## [0.13.1](https://github.com/diegopeixoto/posterpilot/compare/v0.13.0...v0.13.1) (2026-08-22)

One fix, for the minute right after an upgrade: a tab you left open now notices the new release by itself.

### Bug Fixes

* **A tab left open across an upgrade no longer keeps running the old release.** A tab that was open when the container was replaced kept the previous client code for as long as it stayed open. Everything the server sends still refreshed — the version in the footer included — so the page looked current while its buttons and flows were the old ones. That is how an install already on 0.12.2 could still show the last item of a review run without **Apply and finish**. PosterPilot now checks once a minute whether the build it loaded is still the one serving, and the first click after an upgrade becomes a full page load of the same page, on the new code. No banner, nothing to dismiss. ([#116](https://github.com/diegopeixoto/posterpilot/pull/116))

### Upgrading

* No database migrations, no configuration changes.
* One last time by hand: tabs that are open during *this* upgrade are still running 0.13.0 or earlier, which does not have the check, so reload them once after the container restarts. From 0.13.1 onward that happens on its own.

### Contributors

* [@lishremix](https://github.com/lishremix) followed up on [#100](https://github.com/diegopeixoto/posterpilot/issues/100) with a screenshot that should not have been possible — a 0.12.2 footer over a page still missing the 0.12.2 button — and a week later reported it had stopped happening, which is exactly what a tab that finally got reloaded looks like. That is what exposed the stale tab ([#115](https://github.com/diegopeixoto/posterpilot/issues/115)).

## [0.13.0](https://github.com/diegopeixoto/posterpilot/compare/v0.12.2...v0.13.0) (2026-08-13)

### Features

* Appearance is now fully themeable. Choose from eleven built-in themes — including full Overseerr, Sonarr/Radarr and Terminal reskins — with live previews, accessible contrast, accent/background/radius overrides, and top or left navigation where the theme permits it. The original PosterPilot look remains the default. ([#110](https://github.com/diegopeixoto/posterpilot/pull/110))
* Create a theme from the current appearance, edit it, and export or import a versioned `.posterpilot-theme.json` file. Imported CSS is disclosed before activation and validated so escaped spellings cannot hide remote fonts, images, stylesheets or imports. ([#110](https://github.com/diegopeixoto/posterpilot/pull/110))
* Operators can now distinguish a live process from a usable database with `GET /api/ready`, while `/api/health` stays lightweight. Support bundles also include bounded, sanitized SQLite, WAL, filesystem and recent job-attempt diagnostics without exporting the database path, secrets or raw settings. ([#108](https://github.com/diegopeixoto/posterpilot/pull/108), [#109](https://github.com/diegopeixoto/posterpilot/pull/109))

### Upgrading

* No database migration or configuration change is required. Existing installations keep the original PosterPilot theme until another theme is selected. ([#110](https://github.com/diegopeixoto/posterpilot/pull/110))

## [0.12.2](https://github.com/diegopeixoto/posterpilot/compare/v0.12.1...v0.12.2) (2026-08-11)

Two fixes for work that quietly did not finish: a review list that could never be emptied, and a sync that gave up on a whole library because of one title.

### Bug Fixes

* **The last title in a review run can finally be completed.** Working a library down with **Apply and next** left every library permanently reporting one outstanding title, because the last item had no next item and therefore no completing button — only a plain **Apply**, which writes the artwork but never records the review. There was no way to finish it, and no setting that would have helped. The last item now offers **Apply and finish**, which applies, records the review, and returns to the list you came from. ([#101](https://github.com/diegopeixoto/posterpilot/pull/101))
* **One unwritable title no longer abandons the rest of the sync.** A failure while writing a single item — a contended write, a dropped connection, a row the database refused — escaped the loop and ended the entire run, discarding every title after it and reporting the whole sync as one failure. Each item is now isolated: the failure is recorded against that title and the sync carries on. On a ten-title library with one bad entry, that is the difference between two titles synced and nine. A long run of consecutive failures still fails the attempt, because that is the database or the media server rather than the titles, and the job's own retry is the right answer. ([#104](https://github.com/diegopeixoto/posterpilot/pull/104))

### Upgrading

* No database migrations, no configuration changes.

### Still open

* [#91](https://github.com/diegopeixoto/posterpilot/issues/91) remains open. A first sync on a large library can still fail to persist anything; the investigation is ongoing and this release does not address it.

### Contributors

* [@lishremix](https://github.com/lishremix) reported [#100](https://github.com/diegopeixoto/posterpilot/issues/100), noticing that a library always kept one actionable title no matter how much work was done, and saying plainly that they had looked for a way to finalize it and found none. There wasn't one — that was the bug.

## [0.12.1](https://github.com/diegopeixoto/posterpilot/compare/v0.12.0...v0.12.1) (2026-08-10)


### Bug Fixes

* log the cause chain on request errors and retry transient open failures ([#98](https://github.com/diegopeixoto/posterpilot/issues/98)) ([dd28466](https://github.com/diegopeixoto/posterpilot/commit/dd284663a379d387772d24600e068e3afe863cfe))


### Under the hood

* write 0.12.0 release notes ([#96](https://github.com/diegopeixoto/posterpilot/issues/96)) ([3d712b4](https://github.com/diegopeixoto/posterpilot/commit/3d712b40f06440d8e292863daf93bbba702f6a16))

## [0.12.0](https://github.com/diegopeixoto/posterpilot/compare/v0.11.0...v0.12.0) (2026-08-10)

Two things that stopped people cold: a first sync that never finished on a large library, and a migration banner that told you to fix something your config never had.

### Features

* **The Kometa migration banner now names what is actually blocking it.** It used to print one generic error suggesting you remove YAML aliases and merge keys — often from a config containing neither — while the real obstacles were computed and then discarded. Every obstacle is now listed against the library it belongs to: a `libraries:` key matching no synced section comes with a suggestion drawn from your actual section titles (`"Documentarios" does not match any synced section. Similar synced sections: Documentários Filmes, Documentarios Seriados.`), and conflicting types, unsupported types, unowned references and unclassifiable entries each say what they are, in all six languages. The same legacy file listed twice under `metadata_files` is now a fix rather than a dead end: repeats that are provably the same file are collapsed to one entry, while two *different* paths are never merged silently — they are proposed for removal, listed exactly as written, behind their own confirmation checkbox. ([#93](https://github.com/diegopeixoto/posterpilot/pull/93))

### Bug Fixes

* **A large library no longer makes the first sync impossible.** On a Plex section big enough that reading it takes ~30 seconds, every read was abandoned at 20 seconds and retried, three attempts stacking into a 125-second failure that could never have succeeded — no attempt was ever allowed to outlive the server's real response. Library reads now get a 120-second budget per attempt on Plex, Jellyfin and Emby, so a section that answers in half a minute succeeds on the first try. ([#92](https://github.com/diegopeixoto/posterpilot/pull/92))
* **A sync can no longer sit in `running` forever.** A task that hung stayed alive: the heartbeat renewed its lease on a timer whether or not the work advanced, so the lease never expired, recovery never fired, and the only cure was restarting the container. Fifteen minutes with no observable progress now fails the attempt through the normal retry path and stops the abandoned task at its next checkpoint. ([#92](https://github.com/diegopeixoto/posterpilot/pull/92))
* **A retried job no longer shows the previous attempt's error.** A job that was re-claimed kept the old failure text in its row, so a healthy retry looked like a wedged worker. The failure now stays on the attempt it belongs to. ([#92](https://github.com/diegopeixoto/posterpilot/pull/92))

### Under the hood

* The README now shows what the app actually does — four screenshots taken from a populated library instead of two, covering the enlarged preview and artwork coverage — and its screenshots are refreshed by the same one command as the documentation images rather than by hand. The 0.11.0 release notes were also written into `CHANGELOG.md`. ([#89](https://github.com/diegopeixoto/posterpilot/pull/89), [#94](https://github.com/diegopeixoto/posterpilot/pull/94))

### Upgrading

* No database migrations and no configuration changes.
* Library reads now wait up to 120 seconds per attempt instead of 20. A genuinely unreachable server therefore takes longer to report failure than it did before — that is the trade for large libraries being able to sync at all. These reads only happen inside background jobs, never while you are waiting on a page.

### Contributors

* [@ThibaultTourailles](https://github.com/ThibaultTourailles) reported [#91](https://github.com/diegopeixoto/posterpilot/issues/91) with the kind of detail that made it fixable rather than guessable: `curl` timings taken independently of the app, the same failure isolated to a single 3,054-item section, and the observation that the 125-second failures landed on the second every time. Both halves of that report — the stacked retries and the job stuck in `running` — are fixed here.

## [0.11.0](https://github.com/diegopeixoto/posterpilot/compare/v0.10.0...v0.11.0) (2026-08-10)

Every feature and fix below started as an issue from one person. This release is the answer to all eight of them.

### Features

* **Kometa files split by media type** — generated metadata is now `posterpilot-movies.yml` and `posterpilot-shows.yml`, each destination resolved from the media server's authoritative kind (TMDB for movies, TVDB for shows, canonical IMDb as fallback), with numeric mappings emitted as YAML integers the way Kometa 2.x expects. A movie and a show sharing a number can no longer collide. A guided migration moves your existing `posterpilot.yml` across: it previews what it found, classifies entries from real evidence rather than guessing, backs up every target plus `config.yml`, activates the configuration last, and can be resumed, cancelled or rolled back at any point — the legacy file is never deleted. ([#73](https://github.com/diegopeixoto/posterpilot/pull/73), [#74](https://github.com/diegopeixoto/posterpilot/pull/74))
* **Preferred artwork language** — pick a TMDB artwork language in Settings → Providers, independent of the interface language, or let it follow the UI. Artwork TMDB marks as textless always stays available, so a preference never empties a pane of perfectly good posters, and a foreign-language poster is used only when nothing preferred exists — labelled when it happens. Each item also has an on-the-fly Preferred/All switch that leaves your global setting alone. Discovery keeps every language regardless, so changing the preference re-filters instantly instead of re-searching. ([#79](https://github.com/diegopeixoto/posterpilot/pull/79))
* **The whole poster inventory, not the first twenty** — TMDB results were capped at 20 per artwork kind, posters and backdrops counted separately, which is where "capped at 40" came from. Ingestion now validates, de-duplicates and keeps far more, and each pane has a **load more** control reporting how many remain. Posters and backdrops load independently, and candidates you have not revealed do not download their images. ([#79](https://github.com/diegopeixoto/posterpilot/pull/79))
* **Enlarge any candidate** — every tile has its own ⤢ control that opens the full-size artwork uncropped, with its provider, dimensions and language, and previous/next through the candidates currently on screen. It never stages anything: opening, browsing and closing leaves your staged artwork exactly as it was. Works with mouse, keyboard and touch, and returns focus to the button you opened it from. ([#81](https://github.com/diegopeixoto/posterpilot/pull/81))
* **Artwork coverage** — the library, review and item views now report what is actually in place, per destination and per artwork slot, and both lists can be filtered by it — including **needs artwork**. Crucially, a Kometa export says exactly that and never claims artwork was applied: writing a YAML entry proves nothing about what your media server is serving. Artwork replaced outside PosterPilot gets its own state instead of looking like it was never applied, and evidence we could not verify is never reported as absence. ([#82](https://github.com/diegopeixoto/posterpilot/pull/82), [#83](https://github.com/diegopeixoto/posterpilot/pull/83))
* **Provider order you control** — the order providers appear in was really the order their searches happened to finish. It is now the order you set in Settings → Providers, by drag handle or move buttons, and it decides which provider is presented first and breaks ties between equal scores — never overriding a better-scoring cover from further down the list. Disabled providers keep their place. ([#80](https://github.com/diegopeixoto/posterpilot/pull/80))

### Bug Fixes

* TV libraries were matched against TMDB as movies on first sync, so shows resolved to whatever film shared their id — and the wrong artwork followed. Automatic matching now resolves only inside the media server's authoritative movie or TV namespace. Existing installs get a banner offering a targeted repair of just the affected titles, rather than requiring a full rescan. ([#69](https://github.com/diegopeixoto/posterpilot/pull/69))
* Manual TMDB search stopped working after editing the year field, because a partially typed year left the form in an unrecoverable state. Year handling is numeric-or-empty now, and search failures are recoverable instead of terminal. ([#69](https://github.com/diegopeixoto/posterpilot/pull/69))
* Downscaled preview images were written into Kometa metadata instead of the full-resolution asset. Grids browse optimized previews, but what gets applied to your server and written to Kometa is now the canonical original, verified byte-for-byte. ([#72](https://github.com/diegopeixoto/posterpilot/pull/72))
* Staged selections could be lost when discovery re-ran underneath them, and an apply could write over artwork it had not actually verified. Selections now survive rediscovery, and a write refuses when the destination could not be read at all. ([#72](https://github.com/diegopeixoto/posterpilot/pull/72), [#85](https://github.com/diegopeixoto/posterpilot/pull/85))
* Images served with a missing or unusual `Content-Type` — common on home servers and S3-compatible storage — were rejected outright. The declared type is still trusted when it is a known image type; anything else is identified from the file's own bytes. ([#85](https://github.com/diegopeixoto/posterpilot/pull/85))

### Under the hood

* A component test layer running in a real browser, alongside the existing unit and end-to-end suites, because focus handling, live regions and pointer capture are exactly what an emulated DOM models least faithfully. It has already caught two focus bugs that unit tests could not see. ([#80](https://github.com/diegopeixoto/posterpilot/pull/80), [#83](https://github.com/diegopeixoto/posterpilot/pull/83))
* Documentation for everything above in all six languages, and every documentation screenshot is now reproducible from one command instead of being captured by hand. ([#84](https://github.com/diegopeixoto/posterpilot/pull/84))
* Kometa metadata with a hand-edited typo in a slot value no longer fails every export and apply for that entry, collection discovery survives a member deleted mid-request, and TMDB ids filed under the other namespace resolve again. ([#86](https://github.com/diegopeixoto/posterpilot/pull/86), [#87](https://github.com/diegopeixoto/posterpilot/pull/87))

### Upgrading

* **Back up your `data/` directory before upgrading.** Four database migrations run on first start. They are additive — nothing is rewritten or deleted — but there is no downgrade path.
* **Kometa users: your metadata moves to two files.** `posterpilot.yml` is replaced by `posterpilot-movies.yml` and `posterpilot-shows.yml`. The migration is guided and reversible, it backs up your existing files and `config.yml` first, and it never deletes the legacy file. Nothing changes until you run it.
* Artwork coverage starts empty and fills in as titles are synced, applied, or opened — the upgrade deliberately does not guess coverage for artwork applied before it existed.
* No configuration is required. The new artwork-language preference defaults to every language, which is exactly how browsing behaved before.

### Contributors

This release exists because of [@lishremix](https://github.com/lishremix), who filed all eight issues it closes — and did both halves of the work that makes an issue useful.

**Found the bugs**, with enough detail to reproduce them:

* TV libraries resolving against TMDB as movies on first sync, which quietly attached the wrong artwork to entire show libraries ([#64](https://github.com/diegopeixoto/posterpilot/issues/64))
* manual TMDB search dying after the year field was edited ([#61](https://github.com/diegopeixoto/posterpilot/issues/61))
* downscaled preview images being written into Kometa metadata instead of the full-size asset ([#63](https://github.com/diegopeixoto/posterpilot/issues/63))

**Asked for the features**, and framed them well enough to shape how they were built:

* a preferred TMDB artwork language, including the "unless there is no poster in my language" exception that became the labelled fallback ([#62](https://github.com/diegopeixoto/posterpilot/issues/62))
* more than the first page of TMDB results — and the observation that the cap hurt *because* language could not be filtered, which is why both shipped together ([#68](https://github.com/diegopeixoto/posterpilot/issues/68))
* splitting Kometa metadata by media type ([#66](https://github.com/diegopeixoto/posterpilot/issues/66))
* a quick way to enlarge a poster before choosing it ([#65](https://github.com/diegopeixoto/posterpilot/issues/65))
* somewhere to see what artwork has actually been set across servers and libraries ([#67](https://github.com/diegopeixoto/posterpilot/issues/67))

## [0.10.0](https://github.com/diegopeixoto/posterpilot/compare/v0.9.0...v0.10.0) (2026-07-26)

This is the first PosterPilot release built with the community — every Jellyfin fix
below started as a contributed PR, and a substantial share of the features were
upstreamed from the [Bubu31/posterpilot](https://github.com/Bubu31/posterpilot) fork.

### Features

* **ThePosterDB, properly** — optional account sign-in (the site serves placeholder images to anonymous visitors; credentials are encrypted at rest and never required), real contributor sets with author attribution, and the group expanded by default on the item page. For collections, PosterPilot now finds ThePosterDB's own collection sets and matches them onto your members as one coordinated design. ([#48](https://github.com/diegopeixoto/posterpilot/pull/48), [#52](https://github.com/diegopeixoto/posterpilot/pull/52), [#53](https://github.com/diegopeixoto/posterpilot/pull/53))
* **Re-search on demand** — a per-provider ⟳ button on every item's provider group, and a whole-collection re-search that reports how many members succeeded. Each provider also keeps a reserved share of the candidate list, so one high-scoring source can't crowd the others out. ([#50](https://github.com/diegopeixoto/posterpilot/pull/50), [#52](https://github.com/diegopeixoto/posterpilot/pull/52))
* **One-click apply** — a single-item plan with nothing skipped applies in the same click. Any plan carrying a skip, and the apply-and-next flow, keep the confirmation dialog; the server-side preview/confirm contract is unchanged. ([#49](https://github.com/diegopeixoto/posterpilot/pull/49), [#51](https://github.com/diegopeixoto/posterpilot/pull/51))
* **French** — the sixth UI language, across the whole app and the documentation site. ([#54](https://github.com/diegopeixoto/posterpilot/pull/54))
* **Credits where due** — the app and docs footers now carry the version, maintainer, and Aquarela links. ([#47](https://github.com/diegopeixoto/posterpilot/pull/47))

### Bug Fixes

* Applying artwork on Jellyfin 10.11.x failed with a generic error: the server dropped the single-item metadata endpoint. Artwork reads now use the list form 10.11 still serves. ([#38](https://github.com/diegopeixoto/posterpilot/pull/38))
* Jellyfin backdrops were appended behind the existing one, so applies "succeeded" while the visible art never changed. Existing backdrops are now cleared first — order-safely, since Jellyfin's tag order does not match its delete index. ([#40](https://github.com/diegopeixoto/posterpilot/pull/40))
* Merged-version movies appeared two or three times, library extras leaked in as movies, and watched state never arrived. The library — and collections, seasons, and episodes — are now read through the same user-scoped view the Jellyfin UI uses, resolved once per snapshot so mixed reads can't corrupt collection membership. ([#41](https://github.com/diegopeixoto/posterpilot/pull/41), [#45](https://github.com/diegopeixoto/posterpilot/pull/45))
* ThePosterDB discovery always returned nothing: the search page contains no poster images. The matching set page is now opened instead, chosen by strict title *and* year so a remake never gets the wrong film's artwork. ([#42](https://github.com/diegopeixoto/posterpilot/pull/42))
* Even then, every ThePosterDB apply was silently dropped: the site's image CDN wasn't on the trusted-host list. ([#48](https://github.com/diegopeixoto/posterpilot/pull/48))
* Concurrent provider discovery could fail with "database is locked". The database now runs in WAL mode and every discovery write goes through a single write queue. ([#50](https://github.com/diegopeixoto/posterpilot/pull/50), [#53](https://github.com/diegopeixoto/posterpilot/pull/53))
* Candidates from a provider you disabled (or whose credential is gone) no longer appear on the item page; re-enabling brings them back without re-searching. ([#50](https://github.com/diegopeixoto/posterpilot/pull/50))
* The documentation site had failed to build since the Astro 7 upgrade; docs deploys work again. ([#47](https://github.com/diegopeixoto/posterpilot/pull/47))
* Reads could briefly fail with a flashing error while a large sync was writing: reads now retry bounded on database contention, complementing the write queue. ([#58](https://github.com/diegopeixoto/posterpilot/pull/58))
* A stored ThePosterDB password could not be removed from the settings page; a clear control now deletes it on save and returns the provider to anonymous mode. ([#59](https://github.com/diegopeixoto/posterpilot/pull/59))

### Under the hood

* Every new feature is documented — ThePosterDB accounts, collection discovery, re-search, and the one-click contract — in all six languages. ([#51](https://github.com/diegopeixoto/posterpilot/pull/51), [#55](https://github.com/diegopeixoto/posterpilot/pull/55))
* Docs toolchain moved to Astro 7. ([#39](https://github.com/diegopeixoto/posterpilot/pull/39), [#43](https://github.com/diegopeixoto/posterpilot/pull/43))

### Upgrading

* No database migration. WAL mode is applied automatically and is reversible; ThePosterDB credentials are optional and everything works anonymously as before.

### Contributors

* [@nasspium](https://github.com/nasspium) — the entire Jellyfin 10.11 compatibility series and the ThePosterDB set-page fix ([#38](https://github.com/diegopeixoto/posterpilot/pull/38), [#40](https://github.com/diegopeixoto/posterpilot/pull/40), [#41](https://github.com/diegopeixoto/posterpilot/pull/41), [#42](https://github.com/diegopeixoto/posterpilot/pull/42)), each verified against a live server.
* [@Bubu31](https://github.com/Bubu31) (with [@LeGrosBubu](https://github.com/LeGrosBubu)) — ThePosterDB accounts, real sets and collection matching, discovery stability, one-click apply, disabled-provider filtering, and the CDN trust fix, upstreamed from their fork with co-authorship ([#48](https://github.com/diegopeixoto/posterpilot/pull/48)–[#53](https://github.com/diegopeixoto/posterpilot/pull/53)). They also independently found and fixed the Jellyfin bugs above.

## [0.9.0](https://github.com/diegopeixoto/posterpilot/compare/v0.8.0...v0.9.0) (2026-07-13)


### Features

* **Multiple media servers** — name, test, and switch between Plex, Jellyfin, and Emby servers without mixing their libraries or credentials. The existing connection is carried over automatically as a protected default server, so nothing changes until you add a second one. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* **Review inbox** — one queue for everything that needs a decision: unresolved titles, ready suggestions, staged artwork, partial failures, and titles changed on the server. Saved views, manual TMDB matching with an audit trail, and apply-and-next to work straight through. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* **Exact previews, verification, and undo** — every artwork write shows the precise plan first (uploads, Kometa exports, skips), executes only what was confirmed, verifies each destination afterwards, and records a revision per slot. Anything applied can be undone from the artwork timeline — a slot, a season, one revision, or the whole item — restoring the byte-exact artwork that was there before. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* **Collections** — coordinate a collection's own artwork with its members', apply the family as one job, and undo the whole group together. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* **Automation that never applies on its own** — run sync and discovery on an interval, at a time of day, or on a media event, and route the results to the review inbox. Automations are review-only by design: they queue decisions, they never write artwork. Inbound webhooks with one-time tokens included. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* **Backups and recovery** — create, verify, and export application backups. A restore runs a full safety preflight (integrity, schema compatibility, disk space, encryption key), keeps a protected pre-restore safety backup, and stages the swap for the next restart with automatic rollback if readiness checks fail. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* **FUN** — filtered random picks, blind reveal, poster match, an ambient full-screen gallery, and a session planner that fits the available time. All read-only: FUN never applies artwork. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))


### Bug Fixes

* Automations scoped to a library never fired when a sync added new items to more than one library — the event carried ids from every library, and the scoped schedule silently rejected them. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* Changes made after confirming a restore, while the app awaited its restart, were accepted and then discarded by the restore. Writes are now rejected for that window, and every page says why. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* Jellyfin, Emby, and plex.tv requests could hang indefinitely against a stalled server. Every call now has a timeout. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* The review inbox pulled keyboard focus back to the previous card after each action. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))


### Under the hood

* Durable jobs with lease-based crash recovery — undo runs on the queue too, so a large collection undo reports progress and survives a restart. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))
* Diagnostics and support bundles with fail-closed secret redaction, an isolated Playwright suite covering setup through authentication, and reproducible documentation screenshots. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))


### Upgrading

* This release ships a substantial database migration that creates the multi-server, revision, automation, and backup storage, and re-scopes existing media, jobs, and candidates onto the carried-over server. It runs in a single transaction and rolls back cleanly on failure, but back up the `data/` directory before upgrading — there is no downgrade path. ([#35](https://github.com/diegopeixoto/posterpilot/pull/35))

## [0.8.0](https://github.com/diegopeixoto/posterpilot/compare/v0.7.0...v0.8.0) (2026-07-07)


### Features

* **Optional login** — require a username and password to reach PosterPilot, *arr-style: off by default, or on except for local-network addresses. Signed sessions, an `AUTH_MODE` env override that recovers a locked-out instance, and fail-closed handling behind a reverse proxy. Enabling it is non-breaking — existing installs are untouched until you opt in. ([#30](https://github.com/diegopeixoto/posterpilot/pull/30))
* **Faster large libraries** — the library wall now loads a page at a time and fills in as you scroll instead of shipping every title in one payload, and posters are served through a cached, grid-sized thumbnail proxy, so browsing a big library is far snappier. ([#30](https://github.com/diegopeixoto/posterpilot/pull/30))
* **Clearer feedback** — toast notifications for saves and actions, plus skeleton placeholders while the grid loads. ([#30](https://github.com/diegopeixoto/posterpilot/pull/30))
* **Safer by default** — custom-poster uploads are validated by content and size, every response carries baseline security headers, outbound requests honor provider rate limits (`Retry-After`), and authentication events are logged (never the password). ([#30](https://github.com/diegopeixoto/posterpilot/pull/30))


### Under the hood

* Added an ESLint gate, more test coverage (Kometa catalogs), de-duplicated Plex upload code, and began splitting the settings/library pages into components. ([#30](https://github.com/diegopeixoto/posterpilot/pull/30))

## [0.7.0](https://github.com/diegopeixoto/posterpilot/compare/v0.6.0...v0.7.0) (2026-07-02)


### Features

* fun menu with random picker + date-added library sort ([6dc1a83](https://github.com/diegopeixoto/posterpilot/commit/6dc1a83278b610e1284e361c102c0f8be6e4abb7))
* FUN menu with random picker + date-added library sort ([cc96b32](https://github.com/diegopeixoto/posterpilot/commit/cc96b3202a5e4069146f5f7d56e5ee203a39fb5f))


### Bug Fixes

* sort-state drift and shared sort module from self-review ([3f5c86f](https://github.com/diegopeixoto/posterpilot/commit/3f5c86f5e492624f4636381656a4da9e102fd3c8))

## [0.6.0](https://github.com/diegopeixoto/posterpilot/compare/v0.5.0...v0.6.0) (2026-06-28)


### Features

* **Sign in without token hunting** — log in to Jellyfin/Emby with a username and password, or to Plex with a "Login with Plex" button; pasting a token/API key still works as a fallback. ([#23](https://github.com/diegopeixoto/posterpilot/pull/23))
* **Encrypted secrets at rest** — media-server tokens and provider API keys are encrypted (AES-256-GCM) with a key the app generates automatically; existing installs keep working and migrate on the next save. ([#23](https://github.com/diegopeixoto/posterpilot/pull/23))
* **Suggested artwork** — candidates are scored (provider, resolution, aspect) and the best is pre-selected for the show and each season/episode as an overridable suggestion you can turn off. ([#23](https://github.com/diegopeixoto/posterpilot/pull/23))
* **Dry-run preview** — see exactly what a single or bulk apply would upload, export, and skip before committing. ([#23](https://github.com/diegopeixoto/posterpilot/pull/23))
* **Ignore list** — mark items to leave untouched; they're skipped by discovery, apply, and auto-select, and filterable in the library. ([#23](https://github.com/diegopeixoto/posterpilot/pull/23))
* **Faster libraries** — incremental sync skips items unchanged on the server, and bulk apply runs with bounded concurrency. ([#23](https://github.com/diegopeixoto/posterpilot/pull/23))
* **Thumbnail cache** — provider preview images are cached on disk and served through a proxy for snappier browsing. ([#23](https://github.com/diegopeixoto/posterpilot/pull/23))

## [0.5.0](https://github.com/diegopeixoto/posterpilot/compare/v0.4.1...v0.5.0) (2026-06-28)


### Features

* granular season/episode artwork + collapsible artwork sections ([3be1b04](https://github.com/diegopeixoto/posterpilot/commit/3be1b045ea63d6ce29fd2871f14a2f3f87bb5a94))
* granular season/episode artwork + collapsible artwork sections ([193b12d](https://github.com/diegopeixoto/posterpilot/commit/193b12d98cac3d59a789c30f755d650eca413581))


### Bug Fixes

* **poster:** address PR [#20](https://github.com/diegopeixoto/posterpilot/issues/20) review (Copilot + Codex) ([7d2fc74](https://github.com/diegopeixoto/posterpilot/commit/7d2fc74b589679dc711a1b3b0c9179685dd725a2))

## [0.4.1](https://github.com/diegopeixoto/posterpilot/compare/v0.4.0...v0.4.1) (2026-06-27)


### Bug Fixes

* **kometa:** address [#16](https://github.com/diegopeixoto/posterpilot/issues/16) review + archive openspec changes ([f80f6b9](https://github.com/diegopeixoto/posterpilot/commit/f80f6b91ca01007557b7072254663279143b698f))
* **kometa:** address PR [#16](https://github.com/diegopeixoto/posterpilot/issues/16) review ([664e2cb](https://github.com/diegopeixoto/posterpilot/commit/664e2cb699c16cc52970e27bcbaec644ae8ebe83))
* **kometa:** address PR [#18](https://github.com/diegopeixoto/posterpilot/issues/18) review ([7b71198](https://github.com/diegopeixoto/posterpilot/commit/7b7119845d43a07f3ab05e79bb33ef7c20a632af))

## [0.4.0](https://github.com/diegopeixoto/posterpilot/compare/v0.3.2...v0.4.0) (2026-06-26)


### Features

* Kometa manager — manage Kometa's config.yml from a dedicated page ([26782e1](https://github.com/diegopeixoto/posterpilot/commit/26782e12e7c8575fe6ad5880e27ec891912e8c5d))
* **kometa:** co-locate posterpilot.yml with config.yml + config readers/backups ([e458099](https://github.com/diegopeixoto/posterpilot/commit/e4580991ba5555e402178e0a5a5d1d5ad4c2e04b))
* **kometa:** dedicated /kometa manager page with spotlight hero ([69c6ca7](https://github.com/diegopeixoto/posterpilot/commit/69c6ca7f84b6c361a70a37cc1cc12a4dcaa9aab1))
* **kometa:** enrich catalogs from the manual — full sets, descriptions, enums ([1ea724e](https://github.com/diegopeixoto/posterpilot/commit/1ea724ea49a557f1504454cab4bc2455bec0e2d9))
* **kometa:** full orchestration — connectors, overlays, operations, raw, backups ([aeee6c6](https://github.com/diegopeixoto/posterpilot/commit/aeee6c6b77a80d9ccf2b51c8ff5cdeb1fc816264))
* **kometa:** generalize merge engine + connector/overlay/operation catalogs ([a324bcc](https://github.com/diegopeixoto/posterpilot/commit/a324bcc46f1d00f4acfe80d820b15d2bff4a89ae))
* **kometa:** move management off the Settings tab to /kometa; i18n parity ([b76aaf2](https://github.com/diegopeixoto/posterpilot/commit/b76aaf2c064df06d63d407484264100acafe4083))
* manage Kometa config.yml from a new settings tab ([b0db76f](https://github.com/diegopeixoto/posterpilot/commit/b0db76f834a1ff4d27e7b082242fe58f154a0813))

## [0.3.2](https://github.com/diegopeixoto/posterpilot/compare/v0.3.1...v0.3.2) (2026-06-24)


### Bug Fixes

* **unraid:** drop trailing colon from CA category and document store listing ([97d592d](https://github.com/diegopeixoto/posterpilot/commit/97d592dc72fb308f89729c8f3a94646cde09f471))
* **unraid:** fix CA category + document Community Apps store listing ([fc72204](https://github.com/diegopeixoto/posterpilot/commit/fc7220423a94b7cd9e97502190e9f80403e516ec))

## [0.3.1](https://github.com/diegopeixoto/posterpilot/compare/v0.3.0...v0.3.1) (2026-06-24)


### Bug Fixes

* **update:** 1h TTL + stale-while-revalidate for the latest-release check ([e0984f0](https://github.com/diegopeixoto/posterpilot/commit/e0984f022372fd4e0449f94402764c591d8ae271))
* **update:** defer What's New until the check resolves; reword cache note ([3f2665e](https://github.com/diegopeixoto/posterpilot/commit/3f2665e7fa807f665de19d060e42b6fb8ebe29c6))
* **update:** only show What's New once the running version's notes resolve ([2bdd4cb](https://github.com/diegopeixoto/posterpilot/commit/2bdd4cbce8d03f714bcf5779c53efbc687cdf6ef))
* **update:** show running-version notes in What's New, re-check periodically ([2298885](https://github.com/diegopeixoto/posterpilot/commit/2298885b4d2983e75ae964ae4b7714bbc778d601))
* **update:** show running-version notes in What's New, re-check periodically ([c1d820c](https://github.com/diegopeixoto/posterpilot/commit/c1d820cd8c48661f8ded71d864ebc1b6331c67f9))

## [0.3.0](https://github.com/diegopeixoto/posterpilot/compare/v0.2.2...v0.3.0) (2026-06-24)


### ⚠ BREAKING CHANGES

* **i18n:** deployments that set the UI locale via `LANGUAGE` must rename it to `APP_LANGUAGE`. Hosts that had `LANGUAGE` set for unrelated POSIX reasons will now correctly fall through to the saved setting or Accept-Language instead of being locked.

### Features

* **i18n:** show pending state while switching language ([f007fdd](https://github.com/diegopeixoto/posterpilot/commit/f007fdd39cdb2093623819b78f2ed492bbce9f2a))


### Bug Fixes

* **i18n:** rename LANGUAGE env var to APP_LANGUAGE ([f5d5b16](https://github.com/diegopeixoto/posterpilot/commit/f5d5b16b3fad8c69147a4321692826f73801a2c2))
* **settings:** persist numeric fields with type=number inputs ([4937b0d](https://github.com/diegopeixoto/posterpilot/commit/4937b0d16825e724643daa62b8231bdd02e089e8))
* **setup:** require both Plex URL and token before advancing ([5861a6a](https://github.com/diegopeixoto/posterpilot/commit/5861a6afa522648a838ee9fef6a66126ef4ddc7b))
* **ux:** harden destructive actions, validation and a11y across surfaces ([6132e85](https://github.com/diegopeixoto/posterpilot/commit/6132e85a61f7bb836ca67c6ce24dbe0f17f9c2fc))
* **ux:** harden destructive actions, validation, a11y and i18n across surfaces ([b3a6915](https://github.com/diegopeixoto/posterpilot/commit/b3a69150ea9a46eed81fd237e421a9d6d5ea546d))

## [0.2.2](https://github.com/diegopeixoto/posterpilot/compare/v0.2.1...v0.2.2) (2026-06-24)


### Bug Fixes

* **whats-new:** render release notes as markdown ([524c655](https://github.com/diegopeixoto/posterpilot/commit/524c6559eb2c352fcaf19d946b73d1ef91f09082))
* **whats-new:** render release notes as markdown ([bfc421a](https://github.com/diegopeixoto/posterpilot/commit/bfc421a8d10c3ba2135cb65cc7200c3e80664469))

## [0.2.1](https://github.com/diegopeixoto/posterpilot/compare/v0.2.0...v0.2.1) (2026-06-24)


### Bug Fixes

* **a11y:** keep popover focus indicator visible on open ([5415fc5](https://github.com/diegopeixoto/posterpilot/commit/5415fc5ac7e56e7509e3a66494b9edd9d288e971))
* **a11y:** resolve frontend audit findings (WCAG AA, reduced-motion, focus) ([7131258](https://github.com/diegopeixoto/posterpilot/commit/7131258edccb80805a9d688c11ab3c65d15a804c))
* **a11y:** resolve frontend audit findings (WCAG AA, reduced-motion, focus) ([6d4ed94](https://github.com/diegopeixoto/posterpilot/commit/6d4ed94424df3ae2e596d7ec1ac5211a872db623))

## [0.2.0](https://github.com/diegopeixoto/posterpilot/compare/v0.1.0...v0.2.0) (2026-06-23)


### Features

* **branding:** logo'd README hero, favicon, docs logos, Unraid template ([f3add61](https://github.com/diegopeixoto/posterpilot/commit/f3add6113ba8b0ef17546f11279ef5d6f78b7bf4))
* **events:** activity log / events view (*arr-style) ([2be7cfc](https://github.com/diegopeixoto/posterpilot/commit/2be7cfc15b484a7e14783d3b527e8db08ce2f8f3))
* **i18n:** localize UI to en/es/zh/ja/pt-BR with Paraglide + Weblate ([c4ad50e](https://github.com/diegopeixoto/posterpilot/commit/c4ad50ed7625039dc4534c720f0e68a585a94c5a))
* **item:** friendly apply result message ([a4b9976](https://github.com/diegopeixoto/posterpilot/commit/a4b9976b381b30ba78dd92df4eb340e909fa34eb))
* **library:** Notion-style filter & sort (popovers + chips) ([33ddd8e](https://github.com/diegopeixoto/posterpilot/commit/33ddd8ed636ddedb94421cd859fa02567f4efe4a))
* **logging:** rotating file log (LOG_DIR), configurable retention, Clear activity ([4c30947](https://github.com/diegopeixoto/posterpilot/commit/4c30947cc157b83cf45f5c572b21636aff035dda))
* **media-server:** MediaServer abstraction (Plex/Jellyfin/Emby) + Plex login & discovery ([f70fe22](https://github.com/diegopeixoto/posterpilot/commit/f70fe22773f1d69348545cf01a76754d77a80bd2))
* **onboarding,update:** wizard library step + What's New modal ([3bc4df3](https://github.com/diegopeixoto/posterpilot/commit/3bc4df30b730929c01ee77f6670cf1e5ec9611e5))
* **onboarding:** settings tabs, first-install wizard, page titles, UA id ([9c69548](https://github.com/diegopeixoto/posterpilot/commit/9c6954854d7fddfa7ad70914458a3a797e3fb104))
* **oss:** MIT license, community docs, CI, GHCR publishing, release-please, health endpoint ([5d335d9](https://github.com/diegopeixoto/posterpilot/commit/5d335d96d8fbbaa737287956c29125f5191be818))
* **plex,ui:** plain-IP local connections, trademark disclaimer, drop verbose hint ([c875602](https://github.com/diegopeixoto/posterpilot/commit/c8756029db218b09c7f79bbd5681a9101bdaf3e6))
* **providers:** poster-provider abstraction + Fanart.tv, TMDB-artwork, ThePosterDB ([6c6108c](https://github.com/diegopeixoto/posterpilot/commit/6c6108c41f22e4dbf97f71abe4037bf394efb472))
* **ui:** MediUX-style redesign — metadata, artwork sets, custom-set builder ([41ccb36](https://github.com/diegopeixoto/posterpilot/commit/41ccb3623d7df85ec1ba59f43c30f22d7c28f80a))
* **ux:** library polish, update checker, view transitions ([df03665](https://github.com/diegopeixoto/posterpilot/commit/df036659ea7fb33ce07960495ca456cc2a16684d))


### Bug Fixes

* **media-server:** 8s timeout on connection tests so Settings never hangs ([6e226b8](https://github.com/diegopeixoto/posterpilot/commit/6e226b89fb2b71c5ecee4b8e5ccfbf3412543c78))
* **settings:** bound the library fetch to 5s so Settings never hangs ([2506137](https://github.com/diegopeixoto/posterpilot/commit/2506137c385e9b270ba848afcf8ba4eb1b5ca9cd))

## Changelog

All notable changes to PosterPilot are documented in this file.

This file is maintained automatically by
[release-please](https://github.com/googleapis/release-please) from
[Conventional Commits](https://www.conventionalcommits.org/). Do not edit it by
hand — write good commit messages instead.
