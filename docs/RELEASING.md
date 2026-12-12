# Releasing Kurokawa Reader and Kurokawa Tools

The aim: the final push to `main` is boring. Everything that used to go wrong at that step is checked earlier, by one
command here and by the **Preflight** workflow on the work branch.

## The order

1. **Finish the list.** One piece at a time. Do not release update by update: release only when the whole list is done.
2. **Bump the version in both places** for each app you release: `apps/<app>/package.json` and
   `apps/<app>/desktop/package.json` (the preflight fails if they differ). The Tauri shells read the version from
   `package.json`, so there is nothing else to edit.
3. **Write the notes**: `apps/<app>/docs/notes/v<version>.md`, by hand. It must exist, must not be empty and must not
   contain the placeholder `«—»`.
4. **Run the preflight here:**
   ```
   node scripts/preflight.mjs tools        # or reader, or all
   ```
   (`--quick` while working: build, type check, budgets, parity checks, the tests your diff touches and a small smoke
   set. Run the full one before you push for the last time.) Exit code 0 means no new failure.
   **Steps 2 to 5 in one command:** `node scripts/release.mjs <tools|reader> <version>` (a dry run; `--write` does it). It
   bumps (release-prep), stops until you have written the notes (run it again with `--notes-ok`), runs the release check and
   the static preflight, commits `chore(<app>): release <version> [full]`, pushes the work branch, finds or waits for the
   green full Preflight (an earlier green run of the same files counts at once: see «What the release repeats»), and prints
   the exact merge command, with `[<app> only]` in the merge message. It never pushes to `main`.
5. **Push the work branch** (`work-*`, or any branch but `main`) with `[full]` in the head commit's message, or start the **Preflight** workflow by
   hand, and wait for it to be green. It runs the full preflight on Linux, and also compiles what cannot be compiled
   anywhere else: the Android code, the Rust (Tauri) shells with their runtime self-test, and, for Tools, the Rust core
   for Android. You can also start it by hand: Actions → Preflight → Run workflow (app: tools, reader or all).
6. **Read the Windows self-test** (see «Passed on retry» below).
7. **Merge to `main`.** The release workflows start by themselves (see «How a push releases»).
8. After the release is built, report the file sizes.

**Habits that save the long runs.** A version bump makes every later push of the branch a full run (about 20 minutes of
tests; the Windows Tauri check about as long), so bump the version and write the notes in the **last** commit, after a local `node scripts/preflight.mjs <app>` is
clean. The bump itself needs no second full run: when the bump commit differs from a commit with a green full Preflight
only by the version value of the two `package.json` files and by `docs/`, its push runs the quick preflight and names the
earlier run, and the release on `main` uses that run (`scripts/find-green-preflight.mjs`). A manual run is always full. When one shard fails on a flaky test, use **Re-run failed
jobs** on that run instead of pushing again: the release looks at the latest attempt of the run, so the re-run's verdict
counts.

## What runs on a push to a work branch

The **Preflight** workflow is cheap on an ordinary push and complete on request:

- **Other branches** (`ccr-*`, `claude/*`, anything but `main`): a push does nothing (the run's jobs are all skipped)
  unless its head commit message contains **`[full]`**; then the full run, as below. A silent push never cancels a full run
  of its branch in progress.
- **Every push** to a `work-*` branch that changes `apps/**`, `shared/**` or `repo/**`: the **quick** preflight on Linux
  (build, type check, string parity, version and notes, budgets, the tests that **this push** touches and a smoke set; a
  new branch or a forced push, whose old head is not in the history, falls back to the branch's diff against `main`;
  the summary says which of the two chose the tests, and why), and the
  Android compile check of the app when the branch changes `native/android/**`, `capacitor.config.*` or `package.json`
  of that app (Tools also `tests/native/**`). That is the intended rule for the «skipped» Android jobs you see on a
  push that touched no Android paths. When a push itself already starts the Android check by its own trigger, the
  preflight does not start it a second time.
- **Full run**: Actions → Preflight → Run workflow (app: tools, reader or all), a push whose head commit message
  contains **`[full]`**, or any push of a **release branch** (an `apps/*/package.json` version differs from the merge base's:
  the commit you merge then has the green full verdict the release looks for). It runs the full preflight (every test the release workflow runs) and also the Tauri checks
  (Windows, Linux, macOS, with the runtime self-test) and, for Tools, the Rust core for Android, when the branch changes
  that Rust code (always, when started by hand). Do this before the final push.

## One result: shards and the verdict

The tests of an app are split over parallel machines (**shards**), because they cannot share one: they use fixed ports and
shared temp folders, but separate machines do not. `node scripts/preflight.mjs <app> --shard i/n` runs the i-th of n
slices. The split is by measured seconds (`scripts/preflight.timings.json`: test name and arguments → seconds), greedy,
longest test first, so every shard takes about as long; the same inputs always give the same split. How many shards:
`scripts/preflight-plan.mjs`, in the workflow's Plan. Tools: one per 12 planned minutes, 4 to 16; the Reader: one per 25, 4 to 8;
a quick run: one per 12, from 1 up to the same caps. Then the fewest shards that are as fast: the longest test sets a floor
(Tools' `gesturewalk.cjs`, about 19 minutes), so Tools runs 13 shards today, not 16 (16 would finish no sooner and each shard costs about a
minute of set-up). With both apps in one run, Reader + Tools shards stay at 16 or fewer (Reader 5, Tools 11). GitHub runs 20
jobs at once for this account; the Plan's summary says when more want to start and some wait in the queue (a full Tools run:
13 shards, Android compile, Rust core, the three Windows Tauri jobs and, when asked, the Windows drive: 18 or 19, none wait;
`all` with both Tauri checks and the drive: about 24, a few wait for the first jobs to end). The Plan fails at
once, naming the shard, when a shard's planned time does not fit the shard job's 75-minute limit. The split is printed without
running anything: `node scripts/preflight.mjs tools --list` (its `suggested` field) and `--list --shard i/n`. Build, tsc and the static checks run
in shard 1 only (its planned time includes them); every shard builds what its tests need. A test the config splits into parts
(`parts` in `scripts/preflight.config.json`; Reader's `uihunt.cjs` runs as `uihunt.cjs en` and `uihunt.cjs ar`) is timed and
placed part by part.

- `node scripts/preflight.mjs reader --list --shard 2/4` prints that shard's planned tests and seconds as JSON and runs
  nothing; without `--shard` it prints the whole plan.
- The job **Preflight verdict** waits for every shard and for the drives, merges their results into ONE table in the run's summary (every FAIL,
  KNOWN, FIXED, FLAKY and WARN row with its app and shard, and how the tests were chosen), and fails when any row is a FAIL,
  a shard left no result (a cancelled shard is a failure, not a silence), or a **Windows drive** / **Android drive** that ran
  failed or was cancelled (a drive not asked for is skipped and not counted). It also waits for the Tools Tauri check, so on a
  run with that check the verdict ends after it (the check's own jobs carry its result). That job is the single result to read, and the one to
  require.
- **The Windows chain (Tools).** «Tauri check (Tools)» is three Windows machines that start together: **Windows build**
  (builds once, uploads the program the moment it exists, then the installers and the setup program), **Windows self-test**
  (the std-only Rust tests while it waits, then the runtime self-test of that program) and **Windows installer and setup
  program** (makes the installer test's second, higher-version build meanwhile — a different program: its version is compiled
  in — then runs `installtest.ps1` and `setuptest.ps1` on the build's installers). The **Windows drive** starts with them,
  makes its test media and goes on as soon as the program is uploaded. Each waits with `scripts/wait-artifact.mjs` and stops at
  once if the build ended without the artifact. About 11 minutes to the program, so the chain ends at about 18 (the drive);
  with a cold Rust cache about 22. Only the build job saves the Rust cache; the installer job restores it. Its name carries what the run covered: `Preflight verdict [full: reader,tools]`, or `[full: none]` for a quick run.
- **Whole logs.** For every FAIL and FLAKY test the complete output is kept as `preflight-logs/<test>.log`; each shard uploads
  that folder, the tests' pictures and the run's text as the artifact `logs-<app>-<shard>` (7 days), and its result as
  `pf-json-<app>-<shard>`. The table keeps only a test's last lines; the artifact has the rest.
- **Keeping the timings true.** After a full run, download the `pf-json-*` artifacts into one folder and run
  `node scripts/preflight.mjs --write-timings <folder>` (by hand; it merges the measured seconds into the timings file;
  commit it; a run's temp folder in a test's arguments is stored as `$TMP`, as `--list` writes it). `scripts/preflight-timings-from-log.mjs` seeds the file from run logs (it did the first time). A test without a
  figure counts 20 seconds.
- **A new fixed wait.** A `waitForTimeout(` added to a test file (compared with the base) is a WARN row naming file:line, with
  the number of existing ones per app. Tests wait on conditions with deadlines; the existing ones are not touched.

## What the release repeats, and what it does not

Before its long test chain, `release.yml` and `release-tools.yml` ask GitHub (the job's own token, `scripts/find-green-preflight.mjs`)
for a **green full Preflight of the same files**: a run whose `Preflight verdict [full: …]` job succeeded and names this app,
on a commit whose git trees are identical to the released commit's for `apps/<app>` (its `docs/` folder left out, so notes
written after the green run need no new one; `release-check.mjs` still checks them; and the `"version"` value of
`apps/<app>/package.json` and `apps/<app>/desktop/package.json` left out, every other byte of those two files compared, so the
version bump needs no new one either), `shared`, `repo`, `.github/actions` and
the release workflow of that app (the merge commit's second parent, the work branch's head, is the usual match; the
checkout keeps two commits so it can be compared).

- **Found:** only the short chain runs after the build (the updater tests, the start-up budget and the smoke tests), and the
  run's summary names the Preflight run that stood in. About 90 minutes less.
- **Not found** (no full run, a quick run, a failed verdict, other files, a changed chain, or any trouble reaching GitHub): the
  full chain runs — every item of the workflow's one `RELEASE_CHAIN:` line, exactly as written — split over parallel jobs
  **Release tests i/n** (`scripts/release-shards.mjs` picks n from the timings: about 15 minutes each, at most 8;
  `scripts/preflight.mjs <app> --release --shard i/n` runs a shard, from the build job's `dist`). A failing test is run once
  more, alone (FLAKY, «passed on retry»); failing twice fails the release; the updater, signing and installer checks
  (`noRetry` in `scripts/preflight.config.json`) are never retried. **Release tests verdict** puts every shard's rows in one
  table and is what **Publish release** waits for; each shard keeps its whole log as `rel-logs-<shard>`. It is never weaker
  than the old single chain. Two branches that both add to `RELEASE_CHAIN` conflict in git: `node scripts/merge-chain.mjs
  .github/workflows/release.yml` (or `release-tools.yml`) resolves it.

A release whose job GitHub cancelled before any step ran (no machine; on 25 Nov the Reader's macOS and iOS jobs) is re-run once
by itself: `rerun-unstarted.yml` starts when a release run has completed without success, and `scripts/rerun-unstarted.mjs`
asks for «re-run failed jobs» if a job concluded `cancelled` with no step and waited 10 minutes or more. It acts on the first
attempt only, so it cannot loop.

## «As GitHub» on your own computer

Two opt-in modes for a local test run, in `apps/<app>/tests/helpers/asci.cjs` (the same file in both apps). A test takes
them with one line, `require('./helpers/asci.cjs');`; without the variables the line does nothing. No existing test has the line yet
(tests make their pages straight from Playwright; there is no shared helper to hook into, so the file patches the launched
browser instead).

| Variable | What it does | The kind of failure it shows |
|---|---|---|
| `KR_SLOW=4` | The page's CPU runs 4 times slower (`Emulation.setCPUThrottlingRate`). | A timeout that holds on a fast computer and not on a busy two-core runner: `glossarytap.cjs` timed out at its line 207 on GitHub on 25 Nov (both languages, 82 s) and passed here. |
| `KR_WIDE=3` | A style at page start, `* { letter-spacing: .03em !important }` (3 hundredths of an em). | A label that only just fits: text cut off or wrapped once the letters are a little wider (see the «labels fit again» commits, e.g. 7099be1c and ea3cdf22). |

Use them one test at a time: `KR_SLOW=4 node tests/<name>.cjs`, `KR_WIDE=3 node tests/<name>.cjs`.

## What the preflight checks

Every line of the table is one of: `PASS`, `FAIL` (a new failure: the exit code is 1), `KNOWN` (a test that fails on the
untouched baseline and is listed with its reason), `FIXED` (a known failure that now passes: remove it from the list),
`WARN` (look, but it does not fail the run), `SKIP` (not run, the reason is printed), `FLAKY` (failed, then passed on
`--retry`; shown loudly).

| Step | What it means |
|---|---|
| build | `node scripts/build.mjs` works (with `KR_META=1`, as CI builds Tools). |
| tsc --noEmit | The type check, as `npm run typecheck`. |
| version parity | The two `package.json` files carry the same version. A warning if `src/` changed and the version is still the one on `main`. |
| release notes | `docs/notes/v<version>.md` exists, has text, has no `«—»` placeholder. |
| i18n parity | Every key of `en.ts` is in `ar.ts` (a missing Arabic string fails). Japanese, Korean and Chinese are partial on purpose (a missing key falls back to English): the preflight compares with the accepted count in `tests/i18n-baseline.json` and only warns when more keys are missing than that. A key that is in another language but not in `en.ts` fails. After translating, lower the baseline with `node scripts/preflight.mjs <app> --write-i18n-baseline`. |
| every test is in the workflow or listed | Each `tests/*.cjs` is run by the release workflow (`release-tools.yml`, `release.yml`) or is listed with a reason in `tests/not-in-ci.json`. A new test you forgot to add to the workflow fails here. |
| leftovers | No `.only(`, `debugger;`, `console.log('DEBUG…` or merge markers in lines you added. |
| big or junk files | No added file over 1 MB (allow-list in `scripts/preflight.config.json`), no `node_modules`, `dist`, logs or `meta.json` added. |
| yellow/amber colours | Report only: CSS lines you added that contain a yellow or amber colour (the house rule says none). |
| themes | `scripts/themes.mjs --check` (Tools): the generated theme files are up to date. |
| test … | Each test, with the arguments the workflow gives it, one after another, each with a time limit. |
| budget | The start-JS budget with its headroom, read from `perfstart.cjs` (Tools) and `perfbudget.cjs` (Reader). A warning when less than 5 % is left. |

On one machine tests run one after another on purpose: several use the same fixed ports (for example 5483 in Tools, 5196, 5197 and
5199 in Reader) and the same temp folders, so running them side by side would make false failures.

**When a test fails:** run it alone, `node scripts/preflight.mjs <app> --only <name> --verbose`. If it also fails on
`main` (check out `main` in another folder and run the same command), it is a known failure: add it to
`apps/<app>/tests/known-failures.json` with the true reason, how to run it properly and the date. If it passes alone but
failed in the run, it is probably flaky: run with `--retry`, and look at it before releasing.

## «Passed on retry» in the Windows self-test

The **Windows self-test** job of **Tauri check** (`tauri-check.yml`, «Self-test (Windows)») runs the app and lets it check itself. Two of
its screen-translator rows used to fail now and then on the runner with no change of code (2026-11-15). They now try
again once, and say so:

- The row's result reads `PASSED ON RETRY — the first attempt failed: …` with the first failure in full (what the
  picture showed, where the window was, the column of colour bars as letters, the state of «auto»).
- The job summary has a line `PASSED ON RETRY: n check(s)` above the table, and the row shows `ok (PASSED ON RETRY)`.

What to do:

1. **Once**, on a branch you are about to release: it is the known runner timing. Read the first failure in the row.
   If it says the window or the caption was slow (`painted … ms`, `showed no caption in 15 s`), run the job once more
   and go on.
2. **Again on the next run** (the same row, two runs in a row), or any row that says `FAILED TWICE`, or any other
   failure message («the caption took the focus», «not click-through», «the caption went away by itself»; these are
   never tried again): it is probably a real fault in `src-tauri/src/screentr.rs` or `screencap.rs`. Do not release;
   send the row's text to the orchestrator.
3. Never edit a row to hide it. The retry is for timing only, and it is always visible.

## The bridge build: how an old Electron copy still reaches the new app

The Electron program is no longer built. Copies of it still run on people's computers, and each finds its update by file name in the
newest release: Tools — the first file named `…-win-x64.exe` (not the portable), the first `.dmg`, the first `.AppImage`; the Reader — the
same, the portable `…-win-x64-portable.exe` for a portable copy, and, on Windows (installed) and Linux (AppImage), `electron-updater`'s
`latest.yml` / `latest-linux.yml`. The last Electron build, the **bridge build** (Reader `v0.67.0`, Tools `tools-v0.23.0`), makes the hand-over of the
library and installs the Rust build. So every release repeats its files, byte for byte, under those names.

- `scripts/bridge-assets.json` lists them with the SHA-256 each must have; `scripts/bridge-assets.mjs` reads it (`--list`, `--verify <dir>`, `--fill <dir>`, `--yml <dir> --version <v>`).
- The release job, after the Rust build and before the checksums, downloads those files from the bridge release with its own token (`gh release download`), **refuses to go on** if a hash is `TODO`, a file is missing or differs, and, for the Reader, writes `latest.yml` and `latest-linux.yml` afresh: the **new** version over the bridge's own installer / AppImage (so `electron-updater` of an old copy sees a newer version, downloads the bridge build and checks the very file it gets). The macOS Electron updater does not exist (a Mac copy opens the `.dmg`), so there is no `latest-mac.yml`.
- **Before the first release without Electron:** fill the hashes once from the real bridge releases — `gh release download v0.67.0 -D /tmp/rb -p 'KurokawaReader-0.67.0-*'`, `node scripts/bridge-assets.mjs reader --fill /tmp/rb`, the same for `tools-v0.23.0` and `tools` — and commit the result. `node scripts/release-check.mjs <app>` says while any is still `TODO`.
- The notes' file table lists only the Rust files; the carried files are named in one line as «not downloads to choose», and the releases page hides them from any release that has the Rust files.
- Nothing of the bridge is ever rebuilt: if its files have to change, that is a new bridge release and a deliberate edit of the list.

## How a push releases, and the second workflow

A push to `main` starts a release workflow by the paths it changes:

- `release-tools.yml`: `apps/tools/**`, `shared/**`, or the workflow itself. It builds and publishes the pre-release
  `tools-v<version>` from `apps/tools/package.json`.
- `release.yml` (the Reader): `apps/reader/**`, `repo/**`, `shared/**`, or the workflow itself. It builds and publishes
  `v<version>` from `apps/reader/package.json`.

Both can also be started by hand («Run workflow»).

So a merge that touches `shared/**` or `repo/**` starts **both**, whichever app you meant. Each release workflow's first
job, **Meant for this app** (`scripts/release-guard.mjs`), stops the one that is not meant — green, one line in the summary,
nothing built or published:

- The head commit's message contains **`[tools only]`**: the Reader's workflow skips. **`[reader only]`**: Tools' skips.
  `scripts/release.mjs` writes the marker into the merge message it prints.
- A commit of the push other than the head carries the other app's marker, and this app's version already has a published
  release: it skips too (there is nothing new to publish).
- No marker, both markers, or a manual run: built as always. Without a marker the other app's workflow rebuilds the version
  already in its `package.json` and refreshes that release with the new builds.

**Both apps are meant to ship the shared change:** bump both versions, write both notes, run `preflight all`, merge once
without a marker. Two workflows, two new releases. Check the Actions tab after the merge: you should see exactly the
workflows you meant to run (a skipped one shows only its guard job).

## Files

- `scripts/preflight.mjs`: the preflight; `scripts/preflight.config.json`: time limits, smoke sets, budget patterns, size limit, test parts;
  `scripts/preflight.timings.json`: seconds per test for the shard split; `scripts/preflight-verdict.mjs`: the merged table.
- `scripts/find-green-preflight.mjs`, `scripts/rerun-unstarted.mjs` (with their `.test.mjs`): what the release workflows ask GitHub.
- `scripts/preflight-plan.mjs`: the shard counts and the split (`planShards`, shared with `preflight.mjs`); `scripts/release-guard.mjs`:
  which release workflow skips; `scripts/release.mjs`: the one release command; `scripts/gradle-build.sh`: the Android builds,
  tried once more only after a failed download (each with its `.test.mjs`).
- `scripts/wait-artifact.mjs` (with its `.test.mjs`): a job waits for an artifact another job of the same run uploads.
- Caches: the Windows Tauri jobs (`tauri-check.yml` «Windows build», which saves it, and «Windows installer and setup program», which only restores it; `release-tools.yml`) share one `Swatinem/rust-cache` key (OS, toolchain,
  the Cargo.toml files: Cargo.lock is not committed), so a new branch starts from main's release cache; the app's own crate
  is always built afresh. The Android jobs keep Gradle's downloads (`actions/setup-java`, `cache: gradle`, keyed on the app's
  `package.json` and `native/android/overlay.mjs`).
- `scripts/release-prep.mjs`: a `##` heading directly followed by `###` sub-headings is not an empty section (`--finish` kept
  removing it); it prints the headings it keeps before writing, and refuses, exit 1, to drop a heading that has text or a
  sub-heading under it (`scripts/release-prep-headings.test.mjs`).
- `apps/<app>/tests/known-failures.json`, `not-in-ci.json`, `i18n-baseline.json`: what the preflight accepts.
- `.github/workflows/preflight.yml`: the workflow that runs the preflight and the compile checks on a work branch.
