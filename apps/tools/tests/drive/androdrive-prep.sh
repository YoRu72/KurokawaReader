#!/usr/bin/env bash
# preflight.yml «Android drive»: the test media and fonts, made on the ubuntu runner — generated, never downloaded.
#   androdrive-prep.sh <temp dir>
# <temp>/media/test.mp4, test.ass   120 s 1280×720 test picture with its frame number, a tone, two chapters; one Arabic +
#                                   English ASS line over the whole length (windrive-prep.sh's, with the runner's DejaVu)
# <temp>/media/fonts/               the font steps' fonts and media (mkfonts.mjs: the runner's own fonts renamed),
#                                   and plain.mkv: plain.mp4 with plain.srt inside
# <temp>/seed/fonts/KTSeedProbe.ttf «KT Seed Probe»: put in the test APK's assets/fonts, as a font the app carries
set -euo pipefail
T="$1"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
command -v ffmpeg >/dev/null || { sudo apt-get update -qq >/dev/null && sudo apt-get install -y -qq ffmpeg >/dev/null; }
m="$T/media"; mkdir -p "$m" "$T/seed"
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
enc=(-map 0:v -map 1:a -map_metadata 2 -map_chapters 2 -c:v libx264 -profile:v high -pix_fmt yuv420p -preset veryfast -crf 30 -c:a aac -shortest -movflags +faststart)
ff=$(find /usr/share/fonts -name 'DejaVuSans-Bold.ttf' | head -1)
dt="drawtext=fontfile='$ff':text='frame %{frame_num}':fontsize=72:fontcolor=white:box=1:boxcolor=black@0.6:x=40:y=40"
ffmpeg -hide_banner -loglevel error -y "${src[@]}" "${enc[@]}" -vf "$dt" "$m/test.mp4" \
  || { echo "(drawtext failed: the test picture without its frame number)"; ffmpeg -hide_banner -loglevel error -y "${src[@]}" "${enc[@]}" "$m/test.mp4"; }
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
node "$ROOT/tests/drive/mkfonts.mjs" "$m/fonts" "$m/test.mp4" "$T/seed"
# (The plain line inside the video too — plain.mkv —: mpv draws an embedded plain track in the chosen subtitle font,
# where a plain .srt beside the video is drawn by the page on Android.)
ffmpeg -hide_banner -loglevel error -y -i "$m/fonts/plain.mp4" -i "$m/fonts/plain.srt" -map 0:v -map 0:a? -map 1:s -c copy -c:s srt -metadata:s:s:0 language=eng -disposition:s:0 default "$m/fonts/plain.mkv"
ls -la "$m" "$m/fonts" "$T/seed/fonts"
