#!/bin/sh
# The video library's phone rules: KtLibPlan compiled outside its package (it uses no Android) with LibPlanT.java —
# the cover beside a video, the list picture's frame time, a cover's shrink, a track's kind and codec name.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); mkdir -p "$D/src"
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtLibPlan.java" > "$D/src/KtLibPlan.java"
cp "$HERE/LibPlanT.java" "$D/src/"
cd "$D" && javac -encoding UTF-8 -nowarn -d out src/KtLibPlan.java src/LibPlanT.java && java -Xmx64m -cp out LibPlanT
rm -rf "$D"
