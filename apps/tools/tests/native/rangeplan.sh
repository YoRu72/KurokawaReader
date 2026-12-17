#!/bin/sh
# KtRangePlan — KtStream /remote's answer to a player's Range (a network storage's video played with seeking) —
# compiled outside its package with RangePlanT.java; RangePlanT also reads KtStream, KtPlugin and KtRemote for the wiring.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
N="$HERE/../../native/android"
sed 's/^package app.kurokawa.tools;//' "$N/KtRangePlan.java" > "$D/KtRangePlan.java"; cp "$HERE/RangePlanT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out KtRangePlan.java RangePlanT.java
java -Dfile.encoding=UTF-8 -cp out RangePlanT "$N/KtStream.java" "$N/KtPlugin.java" "$N/KtRemote.java"
