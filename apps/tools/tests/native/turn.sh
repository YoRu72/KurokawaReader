#!/bin/sh
# KtTurn (the player's screen turn: the page's words, the app's own orientation given back, the rotate button's lock
# letting go) compiled outside its package and run with TurnT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtTurn.java" > "$D/KtTurn.java"; cp "$HERE/TurnT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out KtTurn.java TurnT.java
java -Dfile.encoding=UTF-8 -cp out TurnT
