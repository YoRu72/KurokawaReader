# AGENTS.md

Goal: correct result, fewest tokens.

## Models
Tree: the root delegates on demand, then integrates and verifies itself.
- Root / orchestrator: Fable 5.2, medium. Plans, briefs, reads results, verifies, merges. Does not do bulk edits or searches.
- Explorer: Haiku 5.5. Finds files, maps code, read-only.
- Worker: Opus 5.5 (`claude-opus-5-5`, never an older Opus), medium. Edits code.
- Tester: Haiku 5.5. Runs tests and screenshots, reports pass/fail with the failing lines.
- One subagent at a time (two only for small, disjoint jobs). Brief with exact files/lines; reports ≤250 words.

## Read
- Search (rg/glob) before opening files; open only needed ranges.
- Don't re-read files already in context or just edited.
- Skip lockfiles, build output, vendored/generated code, `.git`.
- Truncate long command output (`| head`, `| tail`, `-q`).

## Act
- Smallest diff that solves the task. No drive-by refactors, renames, or reformatting.
- Batch independent tool calls in one turn.
- Ask only when blocked by a real ambiguity; otherwise pick the sensible default and state it.
- Run the narrowest relevant test/check, not the full suite, unless asked.

## Write
- Replies: terse; result first; no preamble, recap, or restating the request.
- Show diffs/snippets only when needed; reference `path:line` instead of pasting code.
- No comments explaining obvious code. No new docs unless asked.

## Git
- Conventional, one-line commit subjects. Commit only when asked.

## Project: Kurokawa apps
Code is on this repo's branches: `work-1126` newest work, `main` released (created by the first release merge).
- `apps/reader` (KurokawaReader), `apps/tools` (Kurokawa Tools): TypeScript in `src/`, tests in `tests/*.cjs`, Rust shell in `desktop-tauri/`, Android/iOS overlays in `native/`.
- `shared/shell-rs` shared Rust; `repo/` add-on/theme/scene catalogue; `scripts/` preflight + release; `.github/workflows/` CI.
- Per app (`cd apps/<app>`): `npm run typecheck`, `npm run build`, one test: `node tests/<name>.cjs` (reader takes `en`/`ar`).
- Whole suite: `node scripts/preflight.mjs <reader|tools>` — once per piece, never per edit. Never run two browser tests at once.
- CI is cheap by default; `[full]` in the commit message runs everything. Use it only when Rust/Java changed or before a release.
- Releasing: bump the version and write the notes in the last commit (after a bump every push is a full run; `[full]` is then implied). A flaky shard: «Re-run failed jobs», don't push again.
- Before review or merge read `REVIEW.md` (only rules whose trigger matches the diff); releasing: `docs/RELEASING.md`.
- Strings go in all five languages (`en ar ja ko zh`). Never commit `package-lock.json` or `ktscene.wasm`.
- Commit and push a worker's hand-back before heavy verification.
