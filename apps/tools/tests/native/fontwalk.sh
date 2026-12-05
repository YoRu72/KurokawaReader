#!/bin/sh
# KtFontWalk (the phone's font-folder walk) compiled outside its package and run on made-up trees.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtFontWalk.java" > "$D/KtFontWalk.java"; cp "$HERE/FontWalkT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out KtFontWalk.java FontWalkT.java
java -Dfile.encoding=UTF-8 -cp out FontWalkT
