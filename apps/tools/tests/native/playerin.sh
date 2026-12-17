#!/bin/sh
# KtPlayerIn (the volume keys while the player is up; another app's playlist, MX Player's «video_list») compiled outside
# its package and run with PlayerInT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtPlayerIn.java" > "$D/KtPlayerIn.java"; cp "$HERE/PlayerInT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out KtPlayerIn.java PlayerInT.java
java -Dfile.encoding=UTF-8 -cp out PlayerInT
