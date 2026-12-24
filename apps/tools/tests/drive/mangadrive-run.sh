#!/usr/bin/env bash
# preflight.yml «Android drive (manga in the real app)», run inside the emulator (reactivecircus/android-emulator-runner):
# the test APK installed with its permissions, logcat kept, then the driver (mangaandroid.mjs).
#   mangadrive-run.sh <temp: manga/ made by mangadrive-prep.sh> <the APK> [old]
# Writes <temp>/mangadrive/ (or mangadrive/old): the pictures, results.json, summary.md, drive.log, logcat.txt, logcat-app.txt, and code (0: every required row is ok). A driver
# that does not come to its end leaves what it had found: each row is written when it is known.
set -uo pipefail
T="$1"; APK="$2"; OLD="${3:-}"; OUT="$T/mangadrive${OLD:+/old}"; mkdir -p "$OUT"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; PKG=app.kurokawa.tools; M="$T/manga"
adb wait-for-device
# (An emulator that dies says nothing by itself: its memory kept when it does, and where it stood told in emulator-core.txt.)
CORES="$T/cores"; mkdir -p "$CORES"; if [ -n "${CI:-}" ]; then
  sudo sysctl -q -w kernel.core_pattern="$CORES/core.%e.%p.%s" || true
  for p in $(pgrep -f qemu-system); do sudo prlimit --pid "$p" --core=unlimited:unlimited || true; done
fi
# (The page drawn without the emulator's GPU. The system's web view reads this file on a phone made for testing alone.)
[ -z "${KT_WEBVIEW_SOFT:-}" ] || adb shell "echo '_ --disable-gpu-rasterization --disable-accelerated-2d-canvas --disable-accelerated-video-decode' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line"
{
  echo "sdk $(adb shell getprop ro.build.version.sdk | tr -d '\r'), abis $(adb shell getprop ro.product.cpu.abilist | tr -d '\r'), $(adb shell getprop ro.product.model | tr -d '\r')"
  adb shell wm size; adb shell wm density; adb shell df -h /data; adb shell dumpsys webviewupdate | grep -i "current webview" || true
} | tee "$OUT/device.txt"
adb logcat -G 16M 2>/dev/null || true; adb logcat -c || true
# (The whole phone's in logcat.txt; in logcat-app.txt what the app's own two processes said, and what the phone said of them.)
adb logcat -v time > >(tee "$OUT/logcat.txt" | awk '/Start proc [0-9]+:app\.kurokawa\.tools/ { p = $0; sub(/.*Start proc /, "", p); sub(/:.*/, "", p); own[p] = 1 } { q = $0; sub(/^[^(]*\( */, "", q); sub(/\).*/, "", q); if (q in own || /app\.kurokawa\.tools/) { print; fflush() } }' > "$OUT/logcat-app.txt") 2>&1 &
LP=$!
# (A phone that stops answering — its log ends in the middle, adb waits for ever —: what the emulator's own process is doing
# then, once. An app cannot stop a whole phone; without this the rows only say «the app is not running».)
stuck() {
  local n=0 P
  while sleep 12; do
    if timeout 25 adb shell true >/dev/null 2>&1; then n=0; continue; fi
    n=$((n + 1)); [ "$n" = 2 ] || continue
    P=$(pgrep -f 'qemu-system' | head -n 1); {
      date -u; echo "--- adb"; timeout 5 adb devices; echo "--- memory"; free -m; df -h / | tail -n 1; echo "--- the emulator: ${P:-no process}"
      if [ -n "$P" ]; then
        grep -E 'State|VmRSS|Threads' "/proc/$P/status"; top -H -b -n 1 -p "$P" | head -n 40
        command -v gdb >/dev/null || sudo apt-get install -y -qq gdb >/dev/null 2>&1
        sudo timeout 150 gdb -p "$P" -batch -ex 'set pagination off' -ex 'thread apply all bt 14' 2>/dev/null
      fi
      echo "--- the machine"; sudo dmesg | tail -n 25
      echo "--- its own reports of a crash"; find /tmp "$HOME" -maxdepth 6 \( -name '*.dmp' -o -name 'emu-crash*' \) -mmin -30 2>/dev/null | head; mkdir -p "$OUT/crash"; find /tmp "$HOME" -maxdepth 6 -name '*.dmp' -size -40M -mmin -30 -exec cp {} "$OUT/crash/" \; 2>/dev/null
    } > "$OUT/emulator-stuck.txt" 2>&1
    return
  done
}
stuck & SP=$!
adb install -r -g "$APK" 2>&1 | tail -n 3 | tee -a "$OUT/device.txt"
adb shell pm list packages | grep -q "$PKG" || { printf '| | Step | Result | Note | Picture |\n|---|---|---|---|---|\n| | the APK did not install | **not ok** | %s | |\n' "$(tail -n1 "$OUT/device.txt")" > "$OUT/summary.md"; echo 1 > "$OUT/code"; kill $LP; exit 1; }
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS 2>/dev/null || true
# (Upright, the screen kept on, no lock screen, no hint of Android's over the first pictures, no «isn't responding» of a cold start.)
adb shell settings put system accelerometer_rotation 0; adb shell settings put system user_rotation 0
adb shell svc power stayon true; adb shell input keyevent 82; adb shell wm dismiss-keyguard 2>/dev/null || true
adb shell settings put secure immersive_mode_confirmations confirmed 2>/dev/null || true
adb shell settings put global hide_error_dialogs 1 2>/dev/null || true
# (A field's keyboard would stand over what the drive looks at.)
adb shell settings put secure show_ime_with_hard_keyboard 0 2>/dev/null || true
adb shell 'for i in $(seq 1 30); do [ "$(getprop sys.boot_completed)" = 1 ] && break; sleep 2; done'; sleep "${KT_SETTLE:-45}"
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
node "$HERE/mangaandroid.mjs" --out "$OUT" --repo "$M/repo" --packs "$M/packs" --cert "$M/site.pem" --key "$M/site.key" ${OLD:+--old} ${KT_DRIVE_ARGS:-}
code=$?; echo $code > "$OUT/code"
adb shell dumpsys activity services "$PKG" > "$OUT/services-at-end.txt" 2>&1 || true
adb shell dumpsys activity exit-info "$PKG" > "$OUT/processes-ended.txt" 2>&1 || true
# (The app's own notes of a crash, if any — MainActivity.catchCrashes.)
# (One string: adb joins its words, and what is after the pipe would run outside the app.)
adb shell "run-as $PKG sh -c 'ls -R files/packs no_backup 2>/dev/null | head -n 80; cat files/kt/*crash* 2>/dev/null | tail -n 80'" > "$OUT/app-files.txt" 2>&1 || true
for c in "$CORES"/core.*; do [ -f "$c" ] || continue
  command -v gdb >/dev/null || sudo apt-get install -y -qq gdb >/dev/null 2>&1; sudo chmod a+r "$c"
  { echo "== ${c##*/}, $(du -h "$c" | cut -f1)"; X=$(ls "$ANDROID_HOME"/emulator/qemu/linux-x86_64/qemu-system-x86_64-headless); LD_LIBRARY_PATH="$ANDROID_HOME/emulator/lib64:$ANDROID_HOME/emulator/lib64/qt/lib" timeout 300 gdb "$X" "$c" -batch -ex 'set pagination off' -ex 'info signal' -ex bt -ex 'info sharedlibrary' 2>&1 | tail -n 120; } >> "$OUT/emulator-core.txt"; rm -f "$c"
done
kill $LP $SP 2>/dev/null || true
exit $code
