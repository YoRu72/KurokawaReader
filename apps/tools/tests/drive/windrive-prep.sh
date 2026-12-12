#!/usr/bin/env bash
# preflight.yml «Windows drive»: the test copies and the test media, on the windows-latest runner (Git Bash).
#   windrive-prep.sh <temp dir> <folder holding kurokawa-tools.exe> <desktop/out of mpv-pack.cjs>
# <temp>/KurokawaTools-windows-test/  a portable copy: «Kurokawa Tools.exe», KurokawaTools.portable, mpv/libmpv-2.dll
#                                     (the pinned build, unpacked from the pack and checked) with its version marker
#                                     (.kurokawa-pack, as the release's bundle), NOTICE.md, LICENSE
# <temp>/packtest/kurokawa-tools.exe  the program alone (no DLL beside it): the pack's download path
# <temp>/media/test.mp4, test.ass     120 s 1280×720 test picture with its frame number, a tone, two chapters; one
#                                     Arabic + English ASS line over the whole length. Generated, never downloaded.
# <temp>/media/test-hevc.mkv          20 s 1280×720 10-bit HEVC in Matroska (the video steps). Generated too.
# <temp>/media/fonts/                 the font phase's fonts and media (mkfonts.mjs: Windows' own fonts renamed — none
#                                     committed or downloaded); <portable>/fonts/KTSeedProbe.ttf a font «the program carries»
set -euo pipefail
T="$1"; EXE_DIR="$2"; PACK="$3"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

exe=$(find "$EXE_DIR" -name kurokawa-tools.exe | head -1); [ -n "$exe" ] || { echo "no kurokawa-tools.exe in $EXE_DIR"; exit 1; }
p="$T/KurokawaTools-windows-test"; mkdir -p "$p/mpv" "$T/packtest"
cp "$exe" "$p/Kurokawa Tools.exe"; cp "$exe" "$T/packtest/kurokawa-tools.exe"
printf 'This copy is portable: it never updates itself. (A CI test copy, not a release.)\n' > "$p/KurokawaTools.portable"
gzip -dc "$PACK/KurokawaTools-pack-mpv-win32-x64.gz" > "$p/mpv/libmpv-2.dll"
node -e "
const c = require('crypto'), f = require('fs');
const j = JSON.parse(f.readFileSync(process.argv[2], 'utf8'))['win32-x64'];
const h = c.createHash('sha256').update(f.readFileSync(process.argv[1])).digest('hex');
if (h !== j.unpackedSha256) throw new Error('libmpv-2.dll sha256 ' + h + ' is not the pack\'s ' + j.unpackedSha256);
console.log('libmpv-2.dll sha256 ' + h + ', build ' + j.version + ', from ' + j.source);
" "$p/mpv/libmpv-2.dll" "$PACK/mpv-win32-x64.packpart.json" | tee "$p/mpv/SOURCE.txt"
# (The version marker the release's bundle carries too — mpv-pack.cjs --bundle —: without it the app counts the mpv pack
# missing and its first-start fetch writes the release's pack over this DLL while the drive's first play opens it.)
node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'))['win32-x64'].version)" "$PACK/mpv-win32-x64.packpart.json" > "$p/mpv/.kurokawa-pack"
cat >> "$p/mpv/SOURCE.txt" <<'EOF'
libmpv-2.dll is mpv (https://mpv.io), free software under the GPL-2.0-or-later (this build includes GPL parts).
Its source: https://github.com/mpv-player/mpv; the build scripts of this binary: https://github.com/shinchiro/mpv-winbuild-cmake
EOF
cp "$ROOT/NOTICE.md" "$ROOT/LICENSE" "$p/"
ls -la "$p" "$p/mpv"

command -v ffmpeg >/dev/null || { choco install ffmpeg -y --no-progress >/dev/null; export PATH="$PATH:/c/ProgramData/chocolatey/bin"; }
m="$T/media"; mkdir -p "$m"
cat > "$m/chapters.txt" <<'EOF'
;FFMETADATA1
[CHAPTER]
TIMEBASE=1/1000
START=0
END=15000
title=Opening
[CHAPTER]
TIMEBASE=1/1000
START=15000
END=120000
title=Part two
EOF
src=(-f lavfi -i testsrc2=size=1280x720:rate=30:duration=120 -f lavfi -i sine=frequency=440:duration=120 -i "$m/chapters.txt")
enc=(-map 0:v -map 1:a -map_metadata 2 -map_chapters 2 -c:v libx264 -pix_fmt yuv420p -preset veryfast -crf 30 -c:a aac -shortest)
dt="drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='frame %{frame_num}':fontsize=72:fontcolor=white:box=1:boxcolor=black@0.6:x=40:y=40"
ffmpeg -hide_banner -loglevel error -y "${src[@]}" "${enc[@]}" -vf "$dt" "$m/test.mp4" \
  || { echo "(drawtext failed: the test picture without its frame number)"; ffmpeg -hide_banner -loglevel error -y "${src[@]}" "${enc[@]}" "$m/test.mp4"; }
# (A 10-bit HEVC Matroska file — WebView2's own decoder plays neither — for the video steps: Files' thumbnail, Capture's
# clip and editor, a video background, all through mpv.)
ffmpeg -hide_banner -loglevel error -y -f lavfi -i testsrc2=size=1280x720:rate=24:duration=20 -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -x265-params log-level=error "$m/test-hevc.mkv"
cat > "$m/test.ass" <<'EOF'
[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,56,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,40,40,60,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,9:00:00.00,Default,,0,0,0,,قال لي Hello world ثم مضى
EOF
ffprobe -hide_banner -loglevel error -show_entries format=duration:stream=codec_name:chapter=start_time -of compact "$m/test.mp4" || true
ls -la "$m"
node "$ROOT/tests/drive/mkfonts.mjs" "$m/fonts" "$m/test.mp4" "$p"
ls -la "$m/fonts" "$p/fonts"
