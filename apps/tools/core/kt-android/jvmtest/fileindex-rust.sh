#!/bin/sh
# The phone's file index on the computer (no emulator): KtFileIndex.java over the host build of the library, on temp
# folders laid out as a phone's storage; then with no library: every question answered «cannot say», so the callers walk.
# Usage: sh fileindex-rust.sh <path to libkt_android.so built for this computer>
set -e
SO=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); [ -f "$SO" ] || { echo "no library at $1"; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd); A="$HERE/../../../native/android"; J=$(sh "$HERE/../../../tests/native/jsonjar.sh"); D=$(mktemp -d)
trap 'rm -rf "$D"' EXIT
mkdir -p "$D/src"
for f in KtFileJobs KtFileWalk KtFileIndex; do sed "s/^final class $f/public final class $f/" "$A/$f.java" > "$D/src/$f.java"; done
cp "$A/KtCore.java" "$HERE/FileIndexT.java" "$D/src/"
export LC_ALL=C.UTF-8 LANG=C.UTF-8
cd "$D"; javac -encoding UTF-8 -nowarn -cp "$J" -d out src/*.java
java -Dkt.core.lib="$SO" -cp "out:$J" app.kurokawa.tools.FileIndexT "$D/t1"
echo "== no library"; java -Dkt.core.lib="$D/no-such-lib.so" -cp "out:$J" app.kurokawa.tools.FileIndexT "$D/t2" absent
