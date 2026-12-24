#!/bin/sh
# The walk behind the storage analyzer, its doubles and the search by name (KtFileWalk), and KtFileJobs.write (the
# editor's save), compiled outside their package with FileWalkT.java and run on temp folders.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); mkdir -p "$D/src"; J=$(sh "$HERE/jsonjar.sh"); A="$HERE/../../native/android"
for f in KtFileJobs KtFileWalk; do sed "s/^package app.kurokawa.tools;//; s/^final class $f/public final class $f/" "$A/$f.java" > "$D/src/$f.java"; done
cp "$HERE/FileWalkT.java" "$D/src/"
cd "$D"; javac -encoding UTF-8 -nowarn -cp "$J" -d out src/*.java
s=0; java -Dfile.encoding=UTF-8 -Dsun.jnu.encoding=UTF-8 -cp "out:$J" FileWalkT || s=$?; rm -rf "$D"; exit $s
