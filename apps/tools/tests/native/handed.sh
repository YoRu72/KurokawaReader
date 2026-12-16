#!/bin/sh
# KtHanded (a video handed in by another app, kept until the page takes it) compiled outside its package with HandedT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
J=$(sh "$HERE/jsonjar.sh")
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtHanded.java" > "$D/KtHanded.java"; cp "$HERE/HandedT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -cp "$J" -d out KtHanded.java HandedT.java
java -Dfile.encoding=UTF-8 -cp "out:$J" HandedT
