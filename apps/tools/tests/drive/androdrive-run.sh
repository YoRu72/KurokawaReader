#!/usr/bin/env bash
# preflight.yml «Android drive», run inside the emulator (reactivecircus/android-emulator-runner): the test APK installed
# with its permissions, the test media pushed, logcat kept, then the driver (mpvandroid.mjs).
#   androdrive-run.sh <temp dir: media/ made by androdrive-prep.sh> <the APK>
# Writes <temp>/androdrive/: the pictures, results.json, summary.md, logcat.txt, mpv.log, drive.log.
set -uo pipefail
T="$1"; APK="$2"; OUT="$T/androdrive"; mkdir -p "$OUT"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG=app.kurokawa.tools; D=/sdcard/Download/ktdrive
adb wait-for-device
{
  echo "sdk $(adb shell getprop ro.build.version.sdk | tr -d '\r'), abis $(adb shell getprop ro.product.cpu.abilist | tr -d '\r'), $(adb shell getprop ro.product.model | tr -d '\r')"
  adb shell wm size; adb shell wm density
  unzip -l "$APK" | grep -E 'lib/[^/]+/lib(mpv|player)\.so|assets/fonts/' || true
} | tee "$OUT/device.txt"
adb install -r -g "$APK" 2>&1 | tail -n 3 | tee -a "$OUT/device.txt"
adb shell pm list packages | grep -q "$PKG" || { echo "the APK did not install"; exit 1; }
# (The Files page and mpv read the pushed files by path: «All files access», as a reader would allow it.)
adb shell appops set --uid "$PKG" MANAGE_EXTERNAL_STORAGE allow || true
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS 2>/dev/null || true
adb shell mkdir -p "$D"
adb push "$T/media/test.mp4" "$T/media/test.ass" "$D/" >/dev/null
for f in plain.mp4 plain.srt plain.mkv attached.mkv; do adb push "$T/media/fonts/$f" "$D/" >/dev/null; done
adb shell ls -la "$D" | tee -a "$OUT/device.txt"
# (Upright, the screen kept on, no lock screen, the «full screen» hint of Android not shown over the first pictures.)
adb shell settings put system accelerometer_rotation 0; adb shell settings put system user_rotation 0
adb shell svc power stayon true; adb shell input keyevent 82; adb shell wm dismiss-keyguard 2>/dev/null || true
adb shell settings put secure immersive_mode_confirmations confirmed 2>/dev/null || true
# (A cold emulator's launcher is slow to settle and can raise «isn't responding» over the app: such dialogs kept away,
# and a minute's quiet given to the boot before the drive starts.)
adb shell settings put global hide_error_dialogs 1 2>/dev/null || true
adb shell 'for i in $(seq 1 30); do [ "$(getprop sys.boot_completed)" = 1 ] && break; sleep 2; done'; sleep 45
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
adb logcat -c || true
adb logcat -v time > "$OUT/logcat.txt" 2>&1 &
LP=$!
node "$HERE/mpvandroid.mjs" --out "$OUT" --dir "$D" --fonts "$T/media/fonts"
code=$?
kill $LP 2>/dev/null || true
adb shell run-as "$PKG" ls -la files/subfonts > "$OUT/subfonts-at-end.txt" 2>&1 || true
adb shell ls -la /sdcard/Pictures/Kurokawa > "$OUT/pictures-at-end.txt" 2>&1 || true
# (The app's own crash notes, if any — MainActivity.catchCrashes.)
adb shell run-as "$PKG" sh -c 'ls files; cat files/*crash* 2>/dev/null | tail -n 80' > "$OUT/app-files.txt" 2>&1 || true
exit $code
