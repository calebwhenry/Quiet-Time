# Quiet Time

A private, cross-device app for transcribing the NIV 1984 Bible in a year (Nov 25, 2026 – Nov 24, 2027),
with live accuracy checking, passage-linked notes and a notebook for your own lessons and for notes on other people's.

- **App:** https://calebwhenry.github.io/Quiet-Time/ (static, GitHub Pages)
- **Data:** Supabase project `Quiet Time` (`mlnahaiheauylfbgqpky`), owner-only RLS, signups limited to an allowlist.
- **No Scripture text or personal writing is ever committed here.** The NIV text lives only in Supabase and in each device's IndexedDB cache.

## How it works
| Part | Where |
| --- | --- |
| Reading plan generator / validator | `tools/generate_plan.py`, `tools/validate_plan.py` → `plan/plan.json`, `plan/plan.csv`, `plan/PLAN.md` |
| Live comparison (typing policy) | `src/compare.ts` (+ `compare.test.ts`) |
| Local-first saving & sync | `src/store.ts` (IndexedDB queue → `save_transcriptions` / `save_doc` RPCs with revision checks) |
| Transcribe: the 365 days, pace and projected finish | `src/journey.ts`, `src/progress.ts` (+ `progress.test.ts`) |
| Workspace (Scripture / Transcribe / Notes) | `src/workspace.ts` (the Scripture column runs through the whole Bible, chapter by chapter) |
| Paragraphs, poetry lines and section titles | `src/layout.ts`; built by `tools/build_layout.py` into a private file, picked once in Settings, kept in `user_progress.prefs` (owner-only). **Never commit it: the titles are copyrighted.** |
| Notebook (My lesson / Taking notes) | `src/study.ts`; old sermon drafts are copied in by `src/lessons.ts` |
| Accounts: welcome screen, log in, create a profile, recovery | `src/auth.ts`, `supabase/functions/create-account`, `supabase/functions/recover-password` |
| Challenges (the four cards; Greek and Hebrew are placeholders) | `src/challenges.ts` |
| The Memorize challenge: rounds and phrases (`text`), when each verse is due (`state`, kept in `challenges.settings`), constellations (`figures`), typing first letters (`recite`), the page, Starfall, sound and sky | `src/memorize/` (+ `memorize.test.ts`) |
| The Transcribe challenge (choose the dates; the plan divided over any length) | `src/challenge.ts`, `src/retime.ts` (+ `retime.test.ts`) |
| Schema + RLS | `supabase/migrations/0001_init.sql`, seed in `supabase/seed/` |
| NIV import | `tools/import_bible.py` |

### Comparison policy
Words and punctuation are compared token by token; case and punctuation matter. Spacing and line breaks are not graded
(beyond separating words). Equivalences: curly quotes = straight quotes, `--` = em dash, `-` = en dash, `...` = ellipsis. A dash can be typed as `--`, which becomes one at once, or as a single hyphen, which becomes one when the writer moves on (`dashEdits`).
Verse numbers and headings are display-only and not typed. Paste, drag-drop and browser autocorrect replacements are blocked in
the transcription area (iPad's on-screen QuickType bar can't be fully disabled from a web page: turn off
Settings → General → Keyboard → Auto-Correction / Predictive if it interferes).

### Keyboard
Enter → next verse · Shift-Enter → line break · Backspace at start → previous verse · Option-E → first error ·
Option-N → new note · Option-T / Esc → back to typing.

## Develop
```sh
npm install
cp .env.example .env.local   # or rely on .env.production
npm run dev      # http://localhost:5173
npm test
python3 -I tools/validate_plan.py plan/plan.json plan/inventory.json
```

## Signing in
- One account (the allowlisted email). Accounts on the allowlist are confirmed instantly; no confirmation email.
- **Forgot password:** use the recovery code (Settings → Password & recovery → New recovery code). The sign-in
  screen's "Forgot your password?" resets it through the `recover-password` Edge Function, with no email involved. 5 wrong
  codes lock it for 15 minutes.

## NIV 1984 text
Imported on 2026-11-25; see `supabase/seed/README.md` for provenance and checksum.

## Importing a Bible text (run on your own computer)
1. Put the authorized file outside the repo (e.g. `~/bible-data/niv1984.xml`). Supported: CSV/TSV, JSON, Zefania XML, OSIS XML.
2. Dry run (prints counts, gaps, duplicates, edition markers and a checksum, never verse text):
   `python3 -I tools/import_bible.py ~/bible-data/niv1984.xml --translation "NIV 1984" --show 45012001 50004013`
   Compare the two `--show` verses (Rom 12:1, Phil 4:13) with your printed Bible.
3. Upload with the service-role key in your shell only (Dashboard → Project Settings → API keys):
   ```sh
   export SUPABASE_URL=https://mlnahaiheauylfbgqpky.supabase.co
   export SUPABASE_SERVICE_ROLE_KEY=...   # never commit, never paste into the app
   python3 -I tools/import_bible.py ~/bible-data/niv1984.xml --translation "NIV 1984" --edition "..." --provenance "..." --commit
   ```
4. Re-validate the plan against the real inventory: export `select id from bible_verses order by id` to CSV and run
   `python3 -I tools/validate_plan.py plan/plan.json ids.csv`.

Anything you typed before the import is kept and re-checked automatically the next time each day is opened.

## Study companion (AI)

The ✦ button in the corner (⌥A) opens a conversation with Claude that knows where you are reading, sees your notes, remembers what you ask it to, and can quote classic commentaries (Matthew Henry, Jamieson-Fausset-Brown, Adam Clarke, Tyndale Open Study Notes and others via [bible.helloao.org](https://bible.helloao.org)). Ask it to "remind me when I'm in Luke 1 to explore this" and the reminder steps in when you reach Luke 1.

- Runs in the `assistant` Supabase Edge Function (`supabase/functions/assistant`). It calls the Anthropic API as the signed-in owner, so row-level security still applies. The browser never sees the API key.
- Tables: `supabase/migrations/0004_assistant.sql` (`ai_reminders`, `ai_memories`, `ai_messages`, `ai_usage`).
- Secrets (Supabase → Edge Functions → Secrets): `ANTHROPIC_API_KEY` (required), `ASSISTANT_MODEL` (default `claude-sonnet-5-5`), `ASSISTANT_DAILY_USD` (spend cap per day, default 3).
- The function reuses `src/books.ts`; after editing it run `tools/sync_function_books.sh` and redeploy.

## Hebrew & Greek

The **Hebrew/Greek** button in the workspace (⌥O) opens the original language for the verse you are typing: under each line of English is the Hebrew or Greek behind it, with a transliteration. Hover an English word to light up the original word(s) it translates, or the reverse. Click any Hebrew/Greek word for a word study: pronunciation, part of speech and parsing, a lexicon definition, how the NIV renders it, its Septuagint/Hebrew counterparts, and every verse where it appears (linked to the day in your plan). An English word that appears more than once in a chapter but stands for genuinely different original words (e.g. *love* in John 21: ἀγαπάω and φιλέω) is always softly shaded, whether or not the Hebrew/Greek is showing; hover it to compare.

- Original text and morphology: [MACULA Hebrew](https://github.com/Clear-Bible/macula-hebrew) (Westminster Leningrad Codex) and [MACULA Greek](https://github.com/Clear-Bible/macula-greek) (SBLGNT), Clear Bible / Biblica, CC BY 4.0.
- Definitions: STEPBible.org brief lexicons TBESH (BDB-based) and TBESG (Abbott-Smith), Tyndale House Cambridge, CC BY 4.0.
- **NIV word links are computed, not published.** No free NIV 1984 alignment exists, so `tools/align_interlinear.py` aligns the NIV with the eflomal aligner, guided by Clear Bible's hand-made alignments of the Berean Standard Bible (CC BY 4.0). Only links that both alignment directions agree on are kept; measured against held-out hand-made alignments they are about 86% precise. Unlinked words simply don't highlight. Different-word shading additionally requires that the English word is a usual NIV rendering of each original word and that the words come from different roots.
- `public/il/` holds original-language words, transliterations, lexicon entries and NIV word *positions*; it contains no NIV verse text. A verse whose stored text has a different word count from the build is shown without links rather than with wrong ones.

Rebuild (≈5 minutes; needs `pip install eflomal snowballstemmer`). Put these in a folder outside the repo: `macula-hebrew.tsv` (macula-hebrew `WLC/tsv`), `mg.tsv` (macula-greek `SBLGNT/tsv/macula-greek-SBLGNT.tsv`), `clear/` (the `data` folder of Clear-Bible/Alignments: `sources`, `eng/targets/BSB`, `eng/alignments/BSB`), and `step/` (STEPBible-Data `Lexicons/TBES[GH]*.txt`). Then:

```
python3 tools/align_interlinear.py SRC /path/to/niv1984.xml /tmp/align.pkl --eval
python3 tools/build_interlinear.py SRC /tmp/align.pkl public/il
```

## Genealogical Record

Open **Genealogical Record** from the top navigation or **More** on a phone. Select an indexed name in the Bible or transcription reference panel to open the same canvas in a drawer. Search by name or alias, then select any person to see their family and references. The Gospels tab follows Matthew 1 and Luke 3 separately. Verse previews use the existing authenticated store.

Use **Map** for the original network or **Tree** for the vertical genealogy. Tree arranges the recorded lines from Adam at the top to Jesus in the last row. The rows are approximate. Parent and household links take precedence over estimates from historical setting. Unconnected families sit toward the margins. No dates or new relationships are inferred from position. The two Gospel lists share space down the center and keep their respective links and uncertainty markers. The lens magnifies each axis independently to keep rows horizontal. The toggle retains the open profile and isolated lineage, and **View all** fits the active layout. A link ending in `#/people?view=tree` opens Tree directly.

Drag with a mouse or one finger to pan. Scroll or pinch to zoom. **View all** fits every record on screen. Tap a group label or use the inset map to navigate. **Lens** toggles center magnification. With the canvas focused, arrow keys pan, + and − zoom, 0 fits the map and Enter selects the person nearest the center.

**Isolate lineage** in a person’s profile fits their recorded ancestors and descendants; it does not branch sideways into spouses, siblings or cousins. It preserves disputed, contextual, household and adoptive routes with their existing styling. **Show everyone** restores the full canvas. Selecting a person outside the lineage from search or a profile also restores it.

All profiles include the STEP historical setting, indexed books and first/last passages, namesake disambiguation and a cited family overview. The Profile tab also includes editorial life summaries and key passage references for selected figures. Sparse records expose the available passages rather than supplying invented details.

**Ask about this person** sits at the foot of every profile. The open profile (names, setting, references and family links, never verse text) is sent with the question to the existing `assistant` function in its own conversation, so follow-ups work and the study companion’s chat is untouched. No server change is needed.

In Map, the largest connected family occupies the center. Smaller disconnected families and isolated records are arranged by their earliest indexed passage. Coordinates are fixed at build time. Proximity does not establish kinship. Extra links such as siblings appear when a person is selected.

The compressed name index loads when rendering Scripture. The graph and illustrated portraits load when the record opens. No migration or new key is required. Modern Safari or another browser with gzip DecompressionStream support is required.

Data adapted from [STEPBible.org TIPNR](https://github.com/STEPBible/STEPBible-Data/tree/master/Proper%20Nouns), Tyndale House Cambridge, CC BY 4.0. See [sources, changes and licenses](tools/people-credits.md). To regenerate from unmodified local source downloads outside the project, run

```sh
python3 -I tools/build_people.py /path/to/TIPNR.txt /path/to/Bible-kjv
node tools/layout_people.mjs
python3 -I tools/check_people.py
```

Each edge has one or more references. Cited links have editorial references or come from the Gospel sequences. Inferred links use shared parents or children. Check context flags STEP links for which a heuristic found nearby kinship language. Those passages need review and may not prove the relationship. Disputed links should be read alongside the other accounts. Family coverage is incomplete, especially for unnamed people. Reference checks validate the IDs and structure, not the interpretation.

## Bible map

`#/map` (and the **Map** button in the workspace) opens an era-aware atlas. Every place name in the Scripture panel is an invisible link: click it to open the map at that place, in the era of the passage you are reading.

- Eleven eras on the timeline, from the Patriarchs to the Early Church, each with approximate territories, a short summary and key journeys (Abraham, the Exodus, Paul's journeys and more). Territories are hand-drawn in `tools/map_eras.py` and are deliberately approximate.
- Places come from [OpenBible.info's Bible Geocoding Data](https://www.openbible.info/geo/) (CC BY 4.0), with the verses each place appears in. Coastlines, lakes and rivers are Natural Earth (public domain). Shaded relief loads from the Mapzen/AWS Terrain Tiles service when online.
- **Measure** (ruler button, or `M`): click towns or any point to trace a route, or drag from one town to another. Each leg and the total show distance (mi/km) and travel time for the era's ways of travelling (on foot, with flocks, camel caravan, large company, army, mounted courier, Roman roads, by sea). Times use typical miles-per-day figures and a winding-road factor on straight-line distance; points can be dragged or clicked away, `Backspace` removes the last one.
- Each place card tells what the place was known for, who was worshipped there in the selected era, how it looks today and how it may have looked. The text is hand-written in `tools/places/`; photos are the ones OpenBible.info curated from Wikimedia Commons plus a hand-picked set, loaded from Commons when online, each with its author and licence in the picture viewer. Rebuild with `python3 tools/build_place_info.py mapsrc/Bible-Geocoding-Data`.
- The map data in `public/map/` is open data and contains no Bible text. Verse text in the place card is fetched from your private Supabase data after login.

Rebuild the map data after editing eras (needs Python with `shapely`):

```
git clone --depth 1 https://github.com/openbibleinfo/Bible-Geocoding-Data mapsrc/Bible-Geocoding-Data
for f in ne_10m_land ne_10m_lakes ne_10m_rivers_lake_centerlines; do
  curl -sLo mapsrc/$f.geojson https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/$f.geojson; done
python3 tools/build_map.py mapsrc
```

## Sermon recording (notebook)

On a notebook page, **Record** (top bar) captures the sermon while you type: mono, about 24 kbps (Opus, or AAC on Safari), roughly 11 MB an hour, in five-minute parts. Each part is written to IndexedDB every few seconds, uploaded to the private `recordings` bucket, and transcribed while the sermon continues; Once stopped, the top bar shows **▶** (slides down a slim scrubber: play/pause, ±15 s, **Select**, **≡**, hide) and **●** (records more onto the end of the same recording). **≡** opens a window with the automatic transcript and, on request, **Generate notes** (Claude); both have a copy button. Notes are kept with the page (`meta.rec_notes`), never written into it. Each line typed while recording remembers its moment: during playback those lines light up, and in **Select** mode tapping a line plays from 5 seconds before it was written.

- Function: `supabase/functions/sermon` (modes `transcribe`, `draft`). Migration: `0006_recordings.sql`.
- Secrets: `GROQ_API_KEY` (Whisper large-v3; free tier, counted as $0 unless `GROQ_USD_PER_HOUR` is set) or `OPENAI_API_KEY` (Whisper, about $0.36/hour), plus the existing `ANTHROPIC_API_KEY` for drafting. Spend counts toward `ASSISTANT_DAILY_USD`.
- iPad: keep Quiet Time in front while recording; Safari stops the microphone when you switch apps or lock the screen (the screen is kept awake while recording).
- Supabase's free tier has 1 GB of file storage (~90 hours of sermons). **Delete recording** removes the audio and transcript and keeps your notes.

## Mac app

`src-tauri/` wraps the same app in a native Mac window ([Tauri 2](https://tauri.app), using the Mac's built-in WebKit), so it is the website feature for feature, with its files bundled inside. The shell adds a native Save dialog for exports, opens outside links in the browser, keeps the Mac awake while recording, asks for the microphone, and checks GitHub for updates at launch.

- **Build:** push a tag like `v1.0.1` (or run *Mac app* from the Actions tab). GitHub's macOS runner builds a universal (Apple Silicon + Intel) `Quiet Time_<version>_universal.dmg` and attaches it to a Release.
- **First launch:** the app is ad-hoc signed, not notarized, so macOS asks once: right-click → Open → Open (or System Settings → Privacy & Security → Open Anyway).
- **Updates:** with the repository secret `TAURI_SIGNING_PRIVATE_KEY` set (the private half of the key whose public half is in `tauri.conf.json`), releases also carry `latest.json` and the app offers to update itself. Without it, install new .dmgs by hand.
- **Local build on a Mac:** `npm ci && npm run tauri build -- --target universal-apple-darwin` (needs Rust and Xcode command-line tools).

## Backups
Backup page → **Full backup (JSON)** and **Readable copy (Markdown)**. Restore adds missing items and never overwrites.
The Supabase free tier pauses projects after ~1 week of inactivity and has no downloadable backups, so export regularly.

## Accounts

Anyone can create a profile (13 and over). `profiles` is what makes an account a member: every policy asks `is_owner()`, which now means
"has a profile", *and* `owner_id = auth.uid()`, so people never see each other's writing. Profiles are only ever made by the
`create-account` function. `app_allowlist` holds whoever runs the app (`is_admin()`). On a shared device each person has their own local
database (`openFor` in `src/auth.ts`). The app sends no email: a forgotten password is reset with the recovery code shown at sign-up.

Assistant spending is limited per person (`ASSISTANT_DAILY_USD`, default 3) and for everyone together (`ASSISTANT_TOTAL_USD`, default 15;
the admin is exempt).

Deploying this version, in order: migration `0008_accounts_and_challenges.sql`; functions `create-account` (verify_jwt = false),
`assistant` and `sermon`; then the website and the Mac app.

Each function is deployed as a one-line entry that imports its file from this repository at a fixed commit
(`import "https://raw.githubusercontent.com/calebwhenry/Quiet-Time/<commit>/supabase/functions/<name>/index.ts";`). To release a change:
push it, then redeploy with the new commit.
