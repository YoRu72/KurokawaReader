#!/bin/sh
# Tools 0.28: a GIF as the phone makes it — KtGifRun (the class the app ships) reading this machine's ffmpeg, the frames
# encoded by the Rust core through KtCore, as on Android —, from a clip made here. The same frames through the computer's
# way in (tests/native/gifcli.rs) must give the same bytes: one encoder on both. Then the look's controls, a cancel, a
# clip ffmpeg cannot read, and no core at all.
# Usage: sh gifrun.sh [libkt_android.so built for this computer]  (built here, in a temporary folder, when not given)
set -e
HERE=$(cd "$(dirname "$0")" && pwd); A="$HERE/../../native/android"; K="$HERE/../../core/kt-android"; D=$(mktemp -d)
trap 'rm -rf "$D"' EXIT
for need in ffmpeg ffprobe rustc cargo javac; do command -v $need >/dev/null 2>&1 || { [ -n "$KT_REQUIRE_RUSTC" ] && { echo "$need is needed"; exit 1; }; echo "$need not available - gifrun skipped"; exit 0; }; done
if [ -n "$1" ]; then SO=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); else
  export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$D/target}"; (cd "$K" && cargo build --offline -q); SO="$CARGO_TARGET_DIR/debug/libkt_android.so"; fi
[ -f "$SO" ] || { echo "no library at $SO"; exit 1; }
rustc --edition 2021 -O "$HERE/gifcli.rs" -o "$D/gifcli" 2>/dev/null
mkdir -p "$D/src"; cp "$A/KtCore.java" "$A/KtGifRun.java" "$D/src/"; cp "$HERE/GifRunT.java" "$D/src/"
ffmpeg -v error -y -f lavfi -i "testsrc2=size=320x180:rate=25" -t 2 -c:v mjpeg -q:v 3 "$D/clip.mkv"
cd "$D"; javac -encoding UTF-8 -nowarn -d out src/*.java
java -Dkt.core.lib="$SO" -cp out app.kurokawa.tools.GifRunT "$D"
java -Dkt.core.lib="$D/none.so" -cp out app.kurokawa.tools.GifRunT "$D" absent
