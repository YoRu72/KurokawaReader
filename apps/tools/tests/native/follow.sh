#!/bin/sh
# KtFollowRules and the videos' part of KtLookRules (new videos of followed channels, found while the app is closed)
# compiled outside their package and run with FollowT.java against the table the page's test reads too.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); J=$(sh "$HERE/jsonjar.sh"); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
for f in KtLookRules KtFollowRules; do sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/$f.java" > "$D/$f.java"; done; cp "$HERE/FollowT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -Xlint:none -cp "$J" -d out KtLookRules.java KtFollowRules.java FollowT.java
java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "out:$J" FollowT "$HERE/../data/follow.json"
