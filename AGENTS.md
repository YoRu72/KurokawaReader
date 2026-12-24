# AGENTS.md

How agents work in this repository. One person owns it, reads results on a phone, judges interface work by pictures and pays for every token. Aim for a result that is correct and checked, at a cost that fits the task.

## Working
- The outcome is yours: understand the request, do the work, check the finished result against what was asked, and say plainly what you checked and what you could not.
- Keep a change to what the task needs. One person reviews each release from its diff, and unrelated renames or reformatting hide the real change. Restructure code when the task is better served by it.
- Pick the sensible default and state it. Ask first only where a wrong guess is costly to undo: a release, a merge to `main`, deleting someone's data.
- Check finished work with the tests that cover what changed. The whole suite is long (a full CI run is 4 to 8 shards of about 25 minutes), so run it once per finished piece, not per edit.
- Browser tests share one browser and its ports, so two at once fail each other: run one at a time, and wait for another agent's run to end.
- Context is the budget. Lockfiles, build output, generated or vendored code and long logs are rarely worth reading whole.
- Before a push that is meant to go green, run the static preflight (`node scripts/preflight.mjs <app> --no-tests`) and `node scripts/preflight.mjs <app> --quick` for every app the diff touches.
- If something outside your reach blocks the task (a denied host, a missing tool or key, a failing check you did not cause), say what it is and what you tried, then carry on with the rest.

## Delegating
A sub-agent starts with nothing but your brief and returns a summary, so it costs more than it looks. It pays when:
- pieces are independent and can run side by side, each in its own worktree with files no other agent edits;
- a search is broad and you need the conclusion, not the files;
- a long run (the whole suite, a build) would otherwise hold up your own work.

Do the work yourself when it is a few edits, a lookup whose place you know, or anything quicker to do than to brief.

One model, five effort levels: every agent runs on the session's model (Opus 5.6), and the effort fits the job. The roles are in `.claude/agents/`.

| Role | Effort | For |
|---|---|---|
| main session | medium | plans, edits, everyday coding, integrating and checking |
| `explorer` | low | searching files, reading logs, running a named test |
| `reviewer` | high | debugging, code review, criticising screenshots |
| `migrator` | xhigh | builds and refactors of 30 minutes or more, in its own worktree |
| `hard-case` | max | the deepest reasoning; only after `reviewer` or `migrator` failed on the same problem |

In a Workflow script give the same levels with `effort`, and leave `model` out.

A brief gives the goal, why it matters, what done looks like and what is already known or ruled out. Ask for conclusions with `path:line`. A hand-back is evidence, not a result: look at the diff and run its check before you report it. Commit and push a hand-back before heavy verification, because the container is temporary and unpushed work is lost with it.

## Reporting
- Result first and short; it is read on a phone. Give `path:line` rather than pasted code.
- Interface changes are judged by pictures: send screenshots with the result.
- Comments say why, where the code cannot. New documents only when asked for.

## Git
- Conventional, one-line commit subjects.
- When the checks pass, commit and push to the session's work branch without asking. Merging to `main` and releasing wait for the owner's word.

## Project: Kurokawa apps
`main` is what is released; the newest work is on the session's work branch, which starts from `main`. Older `work-*` and `wip-*` branches are history: don't build on them.
- `apps/reader` (KurokawaReader), `apps/tools` (Kurokawa Tools): TypeScript in `src/`, tests in `tests/*.cjs`, Rust shell in `desktop-tauri/`, Android/iOS overlays in `native/`.
- `shared/shell-rs` shared Rust; `repo/` add-on/theme/scene catalogue; `scripts/` preflight + release; `.github/workflows/` CI.
- Per app (`cd apps/<app>`): `npm run typecheck`, `npm run build`, one test: `node tests/<name>.cjs` (reader takes `en`/`ar`).
- Whole suite: `node scripts/preflight.mjs <reader|tools>`.
- CI is cheap by default on `work-*` branches; `[full]` in the head commit message runs everything (about 20 min of tests, the Windows Tauri check about 30) on any branch but `main`. Use it only when Rust/Java changed or before a release. On other branches a push without `[full]` runs nothing.
- Releasing: `node scripts/release.mjs <app> <version>` (dry run; `--notes-ok --write` to do it) bumps, checks, commits with `[full]`, pushes, waits for the green full Preflight (a version-only bump reuses an earlier green run) and prints the merge with `[<app> only]`, which stops the other app's release workflow. A flaky shard: «Re-run failed jobs», don't push again.
- Before review or merge read `REVIEW.md` (only rules whose trigger matches the diff); releasing: `docs/RELEASING.md`.
- Strings go in all five languages (`en ar ja ko zh`). Never commit `package-lock.json` or `ktscene.wasm`.
