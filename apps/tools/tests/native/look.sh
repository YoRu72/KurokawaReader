#!/bin/sh
# KtLookRules (what the phone decides about news while the app is closed: where a notice goes, what is new, whom to ask,
# the words) compiled outside its package and run with LookT.java against the page's own tables in tests/data/notify.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); J=$(sh "$HERE/jsonjar.sh"); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtLookRules.java" > "$D/KtLookRules.java"; cp "$HERE/LookT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -Xlint:none -cp "$J" -d out KtLookRules.java LookT.java
java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "out:$J" LookT "$HERE/../data/notify"
