#!/usr/bin/env bash
# Kurokawa Tools' desktop shell (apps/tools/desktop-tauri) built and run on Linux — an INTERNAL TEST BUILD for the
# cloud machine (Ubuntu 24.04), never released or packaged: only Windows is shipped. Idempotent: the apt packages and
# tauri-driver installed when missing, the web app and the shell built (release, LTO off for speed), both parts of the
# app's own self-test run under Xvfb (desktop-tauri/selftest.js, KT_SELFTEST — as tauri-check.yml runs it on Windows),
# then the app driven through WebDriver for screenshots. Exits non-zero when a build or a required self-test row fails.
#
#   scripts/linux-testbuild.sh <out-dir> [media-file]
#     <out-dir>: selftest-1.md / -2.md (+ .json, .log), home.png, settings.png, player.png (with a media file), and
#     home/ — the app's HOME for this run (its data, settings, localStorage), fresh each run.
#     KT_SKIP_BUILD=1 skips the builds; KT_SKIP_SELFTEST=1 the self-test; KT_DRIVE_STEPS=<steps.mjs> drives with your
#     own steps instead of the default ones.
#
# Driving the running app (what works here): tauri-driver (cargo install tauri-driver) in front of WebKitGTK's
# WebKitWebDriver (apt webkit2gtk-driver), on Xvfb. tauri-driver listens on 127.0.0.1:4444; a W3C WebDriver session
# with capabilities {"tauri:options": {"application": "<path to kurokawa-tools>"}} starts the app, and then
# /execute/sync runs JS in the page (window.kurokawaTools is the bridge), /element + /click clicks, /screenshot gives a
# PNG of the window. A steps file is an ES module whose default export receives
#   { js(code, ...args), jsAsync(code, ...args), find(css), click(css), wait(jsCondition, ms), shot(name), sleep(ms),
#   rect({ width, height }) }
# e.g. export default async (a) => { await a.js('location.hash = "#/settings"'); await a.sleep(1000); await a.shot('s'); };
# Places: location.hash (#/settings, #/files?p=<dir>, #/videos …, src/router.ts). The player: click a video in Files
# (.files-name[title="<name>"]) with settings.playerWith = "app" (else «ask» / mpv outside); the web engine needs the
# GStreamer plugins below for H.264/AAC (without them the player's recovery hands the file to an outside mpv).
# Notes: llvmpipe GL under Xvfb shows black in captures; WebKit draws fine with WEBKIT_DISABLE_DMABUF_RENDERER=1.
set -euo pipefail

OUT="${1:?usage: scripts/linux-testbuild.sh <out-dir> [media-file]}"
MEDIA="${2:-}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS="$ROOT/apps/tools"
SHELL_DIR="$TOOLS/desktop-tauri/src-tauri"
APP="$SHELL_DIR/target/release/kurokawa-tools"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

PKGS="libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev librsvg2-dev
  libayatana-appindicator3-dev build-essential pkg-config libssl-dev xvfb xauth x11-utils xdotool imagemagick dbus-x11
  libgl1-mesa-dri libmpv-dev mpv webkit2gtk-driver aria2 7zip gstreamer1.0-plugins-base gstreamer1.0-plugins-good
  gstreamer1.0-plugins-bad gstreamer1.0-libav gstreamer1.0-gl"
missing=""
for p in $PKGS; do dpkg -s "$p" >/dev/null 2>&1 || missing="$missing $p"; done
if [ -n "$missing" ]; then
  echo "== apt:$missing"
  SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"
  $SUDO apt-get update -qq
  # shellcheck disable=SC2086
  DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y -qq --no-install-recommends $missing >/dev/null
fi
command -v tauri-driver >/dev/null || cargo install tauri-driver --locked
export PATH="$HOME/.cargo/bin:$PATH"

if [ "${KT_SKIP_BUILD:-}" != 1 ]; then
  echo "== web app"
  (cd "$TOOLS" && { [ -d node_modules ] || npm install --no-audit --no-fund >/dev/null; } && npm run build >/dev/null)
  [ -f "$SHELL_DIR/icons/32x32.png" ] || (cd "$TOOLS/desktop-tauri" && npx --yes @tauri-apps/cli@^2 icon ../desktop/icon.png >/dev/null)
  echo "== shell (cargo build --release, LTO off)"
  (cd "$SHELL_DIR" && CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 cargo build --release -q)
fi
[ -x "$APP" ] || { echo "no $APP"; exit 1; }

export LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1
rm -rf "$OUT/home"; mkdir -p "$OUT/home"
code=0
if [ "${KT_SKIP_SELFTEST:-}" != 1 ]; then
  for part in 1 2; do
    echo "== self-test part $part"
    c=0
    HOME="$OUT/home" KT_SELFTEST="$OUT/selftest-$part.json" KT_SELFTEST_PART=$part KT_SELFTEST_TIMEOUT=330 \
      timeout 400 dbus-run-session -- xvfb-run -a -s "-screen 0 1280x720x24" "$APP" >"$OUT/selftest-$part.log" 2>&1 || c=$?
    node "$TOOLS/desktop-tauri/selftest-report.cjs" "$OUT/selftest-$part.json" "$c" "Linux test build (part $part of 2)" >"$OUT/selftest-$part.md" || true
    echo "   exit $c: $(grep -c '| ok |' "$OUT/selftest-$part.md") ok, $(grep -c '| FAIL |' "$OUT/selftest-$part.md") failed (required: $(grep -c '| FAIL | yes |' "$OUT/selftest-$part.md"))"
    [ "$c" = 0 ] || code=1
  done
fi

echo "== driving (tauri-driver + WebKitWebDriver)"
DRV="$OUT/.drive"; rm -rf "$DRV"; mkdir -p "$DRV"
cat >"$DRV/wd.mjs" <<'EOF'
const [app, out, steps, media] = process.argv.slice(2);
const fs = await import('node:fs');
const W = 'http://127.0.0.1:4444';
async function req(m, p, b) { const r = await fetch(W + p, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); const j = await r.json(); if (!r.ok) throw new Error(m + ' ' + p + ': ' + JSON.stringify(j).slice(0, 400)); return j.value; }
let s;
for (let i = 0; i < 40 && !s; i++) { try { s = await req('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: app } } } }); } catch (e) { if (i === 39) throw e; await new Promise((r) => setTimeout(r, 500)); } }
const sp = '/session/' + s.sessionId;
const a = {
  js: (code, ...args) => req('POST', sp + '/execute/sync', { script: code, args }),
  jsAsync: (code, ...args) => req('POST', sp + '/execute/async', { script: code, args }),
  shot: async (name) => { const b = await req('GET', sp + '/screenshot'); fs.writeFileSync(out + '/' + name + '.png', Buffer.from(b, 'base64')); console.log('   screenshot ' + out + '/' + name + '.png'); },
  find: (css) => req('POST', sp + '/element', { using: 'css selector', value: css }),
  click: async (css) => { const e = await a.find(css); await req('POST', sp + '/element/' + Object.values(e)[0] + '/click', {}); },
  wait: async (code, ms = 15000) => { const until = Date.now() + ms; for (;;) { const v = await a.js(code).catch(() => null); if (v) return v; if (Date.now() > until) throw new Error('timeout: ' + code); await new Promise((r) => setTimeout(r, 250)); } },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  rect: (r) => req('POST', sp + '/window/rect', r),
  media,
};
let code = 0;
try { await (await import(steps)).default(a); } catch (e) { console.error('   FAIL ' + e.message); code = 1; }
await req('DELETE', sp).catch(() => {});
process.exit(code);
EOF
cat >"$DRV/steps.mjs" <<'EOF'
export default async (a) => {
  await a.wait('return !!window.kurokawaTools && !!document.querySelector(".nav-rail")', 30000);
  console.log('   bridge: ' + await a.js('return window.kurokawaTools.os + ", " + Object.keys(window.kurokawaTools).length + " members"'));
  await a.shot('home');
  await a.js('location.hash = "#/settings"'); await a.sleep(1500); await a.shot('settings');
  if (!a.media) return;
  const dir = a.media.replace(/\/[^/]*$/, ''); const name = a.media.split('/').pop();
  // (The app's own player, the web engine: «Watch videos with» = the in-app player, the Player add-on on.)
  await a.js('var s = JSON.parse(localStorage.getItem("kt.settings") || "{}"); s.playerWith = "app"; s.addons = Array.from(new Set((s.addons || []).concat("player"))); localStorage.setItem("kt.settings", JSON.stringify(s)); location.hash = "#/files?p=" + encodeURIComponent(arguments[0]); location.reload();', dir);
  const sel = '.files-name[title="' + name.replace(/"/g, '\\"') + '"]';
  await a.wait('return !!document.querySelector(' + JSON.stringify(sel) + ')', 20000);
  await a.click(sel);
  const v = await a.wait('var v = document.querySelector("video"); return v && v.readyState >= 2 && v.currentTime > 0.5 && JSON.stringify({ w: v.videoWidth, h: v.videoHeight, t: v.currentTime })', 20000);
  console.log('   playing in the web engine: ' + v);
  await a.sleep(1500); await a.shot('player');
};
EOF
STEPS="${KT_DRIVE_STEPS:-$DRV/steps.mjs}"
STEPS="$(cd "$(dirname "$STEPS")" && pwd)/$(basename "$STEPS")"
XS=$(( 90 + RANDOM % 9 ))
while [ -e "/tmp/.X11-unix/X$XS" ]; do XS=$((XS + 1)); done
Xvfb ":$XS" -screen 0 1280x720x24 >/dev/null 2>&1 &
XPID=$!
sleep 1
DISPLAY=":$XS" HOME="$OUT/home" dbus-run-session -- tauri-driver >"$OUT/tauri-driver.log" 2>&1 &
DPID=$!
sleep 2
c=0
DISPLAY=":$XS" timeout 300 node "$DRV/wd.mjs" "$APP" "$OUT" "$STEPS" "$MEDIA" || c=$?
pkill -P "$DPID" 2>/dev/null || true
kill "$DPID" "$XPID" 2>/dev/null || true
wait 2>/dev/null || true
[ "$c" = 0 ] || code=1
echo "== done (exit $code): $OUT"
exit $code
