#!/bin/sh
# The file jobs under way as the notification tells them (KtFileWork) and their speed and time left (KtPace, the twin of
# kt-core's transferpace.rs), compiled outside their package with FileWorkT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); mkdir -p "$D/src"; J=$(sh "$HERE/jsonjar.sh"); A="$HERE/../../native/android"
for f in KtFileJobs KtPace KtFileWork; do sed "s/^package app.kurokawa.tools;//; s/^final class $f/public final class $f/" "$A/$f.java" > "$D/src/$f.java"; done
cp "$HERE/FileWorkT.java" "$D/src/"
cd "$D"; javac -encoding UTF-8 -nowarn -cp "$J" -d out src/*.java
s=0; java -Dfile.encoding=UTF-8 -Dsun.jnu.encoding=UTF-8 -cp "out:$J" FileWorkT || s=$?; rm -rf "$D"; exit $s
