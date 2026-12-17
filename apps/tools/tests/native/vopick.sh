#!/bin/sh
# KtVoPick (mpv's video output asked for mid-file: set now with a surface, else kept for the next one) compiled outside
# its package and run with VoPickT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtVoPick.java" > "$D/KtVoPick.java"; cp "$HERE/VoPickT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out KtVoPick.java VoPickT.java
java -Dfile.encoding=UTF-8 -cp out VoPickT
