#!/bin/sh
# KtChapterRound (looking for new chapters while the app is closed) compiled outside its package and run with RoundT.java
# against made-up sites.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); J=$(sh "$HERE/jsonjar.sh"); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
for f in KtLookRules KtChapterRound; do sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/$f.java" > "$D/$f.java"; done; cp "$HERE/RoundT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -Xlint:none -cp "$J" -d out KtLookRules.java KtChapterRound.java RoundT.java
java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "out:$J" RoundT
