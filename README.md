# NED Alliance

Public English website for **[NED] Noble Elite Destroyers**, Last Plague Asylum, server 315.

This first version is a Rust server that renders guide pages from the alliance notes. It covers the alliance snapshot, the weekly calendar, Alliance Duel (AvA) tasks and points, the Eras page for Era of Revival and Frozen Era, the events guide, Elixir Scramble, gift codes, Sanctuary upgrades on the home page, and the FAQ. When `LAP_API_KEY` is set, the home totals and the members page use the tracker. Gift codes are read from the public tracker page and do not need that key.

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

The home page and the duel page choose the day from the current UTC date: Monday is Day 1 through Saturday is Day 6, and Sunday is rest. That weekday mapping is still marked to confirm in the notes, and the FAQ says the day may change at 00:00 UTC. The live server renders the day at request time. The static export includes every day table, and the page script selects the current UTC day in the browser.

The same Rust templates can be exported as a static site for hosts that serve HTML files:

```bash
cargo run -- --export public
npm run build
```

## Pages

| Path | Content |
|---|---|
| `/` | Alliance presentation, today’s duel tasks and point table, Sanctuary level picker for the next buildings, and links to the guides |
| `/today` | Countdown to the next 00:00 UTC duel day change, then today’s task cards |
| `/calendar` | Weekly duel and event calendar, with clocks converted to the visitor’s local time |
| `/ava` | Weekday Alliance Duel themes and point tables |
| `/events` | Alliance, kingdom, and solo events |
| `/eras` | Era list. `#revival` and `#frozen` open that era |
| `/revival` | Redirects to Era of Revival on the Eras page |
| `/frozen` | Redirects to Frozen Era on the Eras page |
| `/elixir` | Elixir Scramble |
| `/codes` | Working gift codes read from the Last Asylum Tracker page, with the 24 December 2026 list as a fallback |
| `/members` | Alliance snapshot. Live roster, power history, and officer activity are not published |
| `/sanctuary` | Redirects to the Sanctuary level picker on the home page |
| `/faq` | FAQ, including items still marked unfinished |

## Content notes

Guide text is translated or copied from the NED source notes. Numbers are kept exact. Where those notes disagree (duel points as fixed vs variable, weekday mapping, squad counts, hero lists), the site shows the caveat instead of picking one version.

No API keys belong in this repository. Set `LAP_API_KEY` in the server environment to fill the home totals and the members page from the Last Asylum Tracker. The key stays on the server and is not written into the pages. The members page shows name, rank, Sanctuary, power, kills, and recorded squads, with the tracker hero portraits and levels. It does not show weekly activity, map coordinates, or Alliance Duel scores, because the tracker does not publish duel points. Daily power history needs scheduled storage. Weekly activity stays with R4 and R5 and is not published.

Calendar clocks labeled server time are converted with the player-reported offset UTC−2. The NED notes do not name that offset. The Server Time line in the game settings is the check. Alliance Duel day change stays on 00:00 UTC.
