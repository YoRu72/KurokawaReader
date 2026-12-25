#!/usr/bin/env bash
# android-check-reader.yml «drive», inside the emulator: the test APK installed, the phone made quiet, then readerbars.mjs.
set -uo pipefail
T="$1"; OUT="$T/bars"; mkdir -p "$OUT"; HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
adb wait-for-device; adb shell '/system/bin/echo sdk $(getprop ro.build.version.sdk)' | tee "$OUT/device.txt"
adb logcat -c || true; adb logcat -v time > "$OUT/logcat.txt" 2>&1 & LP=$!
# (The page drawn without the emulator's GPU, as the manga drive's: with it the emulator itself was gone as a comic opened.)
adb shell "echo '_ --disable-gpu-rasterization --disable-accelerated-2d-canvas --disable-accelerated-video-decode' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line"
adb install -r -g "$T/reader-debug.apk" 2>&1 | tail -n 2 | tee -a "$OUT/device.txt"
adb shell settings put system accelerometer_rotation 0; adb shell svc power stayon true; adb shell input keyevent 82
adb shell settings put secure immersive_mode_confirmations confirmed; adb shell settings put global hide_error_dialogs 1
adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton || true
sleep "${KT_SETTLE:-40}"; adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
KT_PKG=app.kurokawa.reader node "$HERE/readerbars.mjs" --out "$OUT" 2>&1 | tee "$OUT/drive.log"; code=${PIPESTATUS[0]}
kill $LP; exit "$code"
