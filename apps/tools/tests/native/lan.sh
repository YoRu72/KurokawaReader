#!/bin/sh
# KtLanRules (the phone's LAN finder lines) compiled outside its package and run with LanT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtLanRules.java" > "$D/KtLanRules.java"; cp "$HERE/LanT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out KtLanRules.java LanT.java
java -Dfile.encoding=UTF-8 -cp out LanT
