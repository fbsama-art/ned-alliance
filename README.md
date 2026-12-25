# NED Alliance

Public English website for **[NED] Noble Elite Destroyers**, Last Plague Asylum, server 315.

This first version is a Rust server that renders guide pages from the alliance notes. It covers Alliance Duel (AvA) tasks and points, the Eras page for Era of Revival and Frozen Era, Elixir Scramble, Sanctuary upgrades on the home page, and the FAQ. Live Last Asylum Tracker data is not wired in yet.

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
| `/` | Alliance intro, today’s duel tasks and point table, Sanctuary level picker for the next buildings, and links to the guides |
| `/ava` | Weekday Alliance Duel themes and point tables |
| `/eras` | Era list. `#revival` and `#frozen` open that era |
| `/revival` | Redirects to Era of Revival on the Eras page |
| `/frozen` | Redirects to Frozen Era on the Eras page |
| `/elixir` | Elixir Scramble |
| `/sanctuary` | Redirects to the Sanctuary level picker on the home page |
| `/faq` | FAQ, including items still marked unfinished |

## Content notes

Guide text is translated or copied from the NED source notes. Numbers are kept exact. Where those notes disagree (duel points as fixed vs variable, weekday mapping, squad counts, hero lists), the site shows the caveat instead of picking one version.

No API keys belong in this repository. Tracker API notes were background only for this version.
