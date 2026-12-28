# NED Alliance

Public English website for **[NED] Noble Elite Destroyers**, Last Plague Asylum, server 315.

This first version is a Rust server that renders guide pages from the alliance notes. It covers the weekly calendar, Alliance Duel (AvA) tasks and points, the Eras page for Era of Revival and Frozen Era, the events guide, Elixir Scramble, gift codes, Sanctuary upgrades on the home page, and the FAQ. When `LAP_API_KEY` is set (up to five keys, see [Tracker keys](#tracker-keys)), the tracker reading is saved for admin scores and ranking portraits. Gift codes are read from the public tracker page and do not need that key. The Members page lists the alliance players from that saved reading. Names and ranks come from the alliance card. Power, sanctuary, kills, and squads come from each player profile. If a profile is missing, the row says so and does not show the alliance-card power or sanctuary. The home page does not show the alliance snapshot.

## Run locally

You need a current stable Rust toolchain (1.85 or newer). The repo includes `rust-toolchain.toml`.

```bash
cargo run
```

Then open [http://127.0.0.1:3000](http://127.0.0.1:3000).

The server listens on `0.0.0.0:3000` by default. Override the port with `PORT`:

```bash
PORT=8080 cargo run
```

The home page and the duel page choose the day from server time, with the day changing at 00:00 server time: Monday is Day 1 through Saturday is Day 6, and Sunday is rest. That weekday mapping is still marked to confirm in the notes. The live server renders the day at request time. The static export includes every day table, and the page script selects the current duel day in the browser.

The site has two modes. A first visit opens in Beginner. The choice is saved in that browser only (`localStorage` key `ned-site-mode`) and is not stored on the server. Beginner shows a short landing page: the alliance welcome, today’s duel tasks, era basics, and gift codes, with no site menu. Advanced is the full site, including the menu. A sliding switch at the top right of the logo bar and the menu bar changes the mode. In Beginner, any other page URL returns to the beginner landing until the visitor switches to Advanced.

The same Rust templates can be exported as a static site for hosts that serve HTML files:

```bash
cargo run -- --export public
npm run build
```

## Pages

| Path | Content |
|---|---|
| `/` | Beginner landing by default: alliance welcome, today’s duel tasks, era basics, and gift codes. Advanced mode shows the current home page: today’s duel countdown, task table, the daily and weekly Alliance Duel top 20, Sanctuary level picker, and links to the guides. Leader, power, and member count are not shown |
| `/today` | Redirects to today’s Alliance Duel on the home page |
| `/calendar` | Weekly duel and event calendar, with clocks shown in server time |
| `/ava` | Weekday Alliance Duel themes and point tables |
| `/events` | Alliance, kingdom, and solo events |
| `/eras` | Era list. `#revival` and `#frozen` open that era |
| `/revival` | Redirects to Era of Revival on the Eras page |
| `/frozen` | Redirects to Frozen Era on the Eras page |
| `/elixir` | Elixir Scramble |
| `/codes` | Working gift codes read from the Last Asylum Tracker page, with the 24 December 2026 list as a fallback |
| `/members` | Alliance players with power, kills, squads, and the in-game image, from the saved tracker copy |
| `/sanctuary` | Redirects to the Sanctuary level picker on the home page |
| `/faq` | FAQ, including items still marked unfinished |
| `/admin` | Officer page for participation scores and the Alliance Duel top 20. It is not in the menu. The page asks for the `ADMIN_PASSWORD` secret. |

## Content notes

Guide text is translated or copied from the NED source notes. Numbers are kept exact. Where those notes disagree (duel points as fixed vs variable, weekday mapping, squad counts, hero lists), the site shows the caveat instead of picking one version.

No API keys belong in this repository. Set `LAP_API_KEY` in the server environment so the tracker refresh can save a reading. The key stays on the server and is not written into the pages. The published app refreshes the tracker once when the server starts or the site is built, then once in each clock hour. It stores that reading in Postgres, in `tracker_snapshot`: the public roster and the admin participation scores from the same alliance card. Opening a page reads that saved snapshot and does not call the tracker. `/admin` also reads the saved participation scores. It calls the tracker only when a score is missing and the hourly window has already passed. If the tracker refuses the call, including when the daily quota is used up, the site keeps the last saved reading and does not retry in a tight loop. The local Rust server still keeps its own roster cache in `data/roster-cache.json`. `data/roster-public.json` remains the fallback roster when the published database has no snapshot yet. The Members page reads that saved roster. The alliance call is used only to know who the members are. Each member’s power, sanctuary, kills, and squads are read from `GET /v1/players/{uid}`. A free key still receives the tracker’s stored copy. A Pro key is required for a live lookup, and `?fresh=1` stays Pro only. The site refreshes that stored copy at most once an hour, so a Members reading can be up to about an hour behind the tracker copy, and the tracker copy itself can be older than that. The home page does not show the alliance snapshot. The power total on `/api/roster` is the sum of those member powers. A member whose power is missing is named and left out of that sum. The home page top 20 lists are filled on `/admin`. That page is not in the menu and asks for the admin password. It saves up to 20 names and scores for each duel day, and up to 20 for the week. The published app keeps those lists in its database, so a save stays after a restart. The local Rust page `/rank-entry` still writes `data/duel-rankings.json` for a checkout of this repository. Places 1, 2, and 3 use the in-game rank badges. A name that matches the roster shows that player’s profile picture and frame. Daily power history needs scheduled storage. Weekly activity stays with R4 and R5 and is not published.

### Tracker keys

The server reads up to five secrets, in this order: `LAP_API_KEY`, `LAP_API_KEY_2`, `LAP_API_KEY_3`, `LAP_API_KEY_4`, `LAP_API_KEY_5`. An empty one is skipped. When the tracker answers `429`, or reports no requests left, that key is set aside until 00:00 UTC and the same request goes to the next key. A key refused with `401` is skipped for that refresh only. When every key is out of quota, the site makes no tracker calls until 00:00 UTC and the pages keep the last complete reading. A reading cut off part way is not saved.

The [tracker docs](https://api.lastasylumtracker.com/docs) set the limit per account (1,000 requests per UTC day, 2,000 for a paid Patreon membership), and each account has one key. Five keys therefore need five tracker accounts. One full refresh is one request for the alliance plus one per member.

The published app keeps the per-key state in `tracker_snapshot.key_blocks`, and the local Rust server keeps it in `data/tracker-quota.json`. Both store secret names, not values. Run the Node tests with `npm test` and the Rust tests with `cargo test`.

Calendar clocks are shown in server time. Server time uses the player-reported offset UTC−2. The NED notes do not name that offset. The Server Time line in the game settings is the check. Alliance Duel day change is 00:00 server time. Frozen Era war days stay off the calendar until Season 2 starts on 22 February 2027 at 02:00 UTC, and they leave the calendar when that era ends.
