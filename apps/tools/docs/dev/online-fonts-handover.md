# Online fonts — hand-over

Branch `work-tools-fonts` (off main `188db6e4`, Tools 0.26.7). Not merged, not released. No version bump, no release notes yet.

## What is built
| Part | Where |
| --- | --- |
| Source definitions (page kind and catalogue kind); hosts and labels live only here | `src/player/fontNet/source.ts`, `sources.ts` |
| Checked fetch: search → font page → file, zip support, magic bytes + name table, allow-listed hosts, redirects checked per hop | `fontNet/fetcher.ts` |
| Queue: 1 request a second per host, one job per family, miss cache (1 day), host pause on a check page, low-priority asks | `fontNet/queue.ts` |
| Store: sha256, source, licence, LRU cap, fonts in use kept | `fontNet/store.ts` |
| Engine entry: `ensureFonts`, `subscribe`, states, retry when back online, hand-over to the player with one rebuild | `fontNet/index.ts`, `player/subtitles.ts` |
| Name rules, subsets by script | `fontNet/normalise.ts` |
| Screens: player Fonts list, settings group | `fontNet/ui.ts`, `views/settings.ts`, `styles/anime.css` |
| Check page shown to the user (phone: page view sharing the app's session) | `fontNet/index.ts` `openCheck`, `fontNet/appNet.ts` |
| PC check window: the user passes the check and downloads there; the app picks the file up and verifies it | `desktop-tauri/src-tauri/src/fontwin.rs`, `fontwindow.rs`, `bridge.js` |
| Phone «Save to my fonts folder» / «Save all» | `native/android/KtPlugin.java` `fontsSave`, `KtFontWalk.java`, `fontNet/keepNative.ts` |
| PC «Install for this Windows account» / «Install all» / uninstall | `src-tauri/src/fontinstall.rs`, `fontkeep.rs` |
| Shared skip/dedupe rule (TS, Java, Rust read one table) | `fontNet/keep.ts`, `tests/data/fontkeep-cases.txt` |
| Fetch ahead when a download finishes | `fontNet/prefetch.ts`, `downloads/done.ts` |
| Stand-in table and «not freely available» note | `fontNet/twins.ts` |

## Rules that must hold
- A source's check is never solved, scripted, clicked or timed by the app. Nothing is evaluated in a check page or window. No cookies are copied between contexts. No header or User-Agent is changed.
- Only the font's name is sent. Only allow-listed hosts are contacted.
- No font file in the repository. Tests use a local stub with made-up names; no test contacts a real site.
- No site names in strings, comments or tests — only in `sources.ts`.

## Tests
`fontnet`, `fontnetui`, `fontnetcheck`, `fontnetkeep`, `fontnetcat`, `fontnetpcwin` (all in the release chain), plus `placeholderfetch`, `subfonts267`, `tests/native/fontwalk.sh`, and the Rust unit tests in `fontkeep.rs` and `fontwin.rs`.

## Open
- Only one page source is defined. Two more need their page layouts (a saved search page and a saved font page each).
- The catalogue source was written from its public documentation and never contacted.
- Stand-in fonts cannot be drawn: the player has no per-family font swap. The settings switch is hidden; only the note shows.
- Prefetch reads `.ass`/`.ssa` files inside a download only, and never runs on mobile data.
- Sources reorder with arrows, not drag. «Clear» has no undo.
- After a phone save the fonts folder is not rescanned at once.
- Not verified on a phone, on a Windows machine, or against any real site.
- The Arabic interface's collapsed word gaps are app-wide and not part of this work.
