#!/bin/sh
# KtShareServer (the phone's «Share over Wi-Fi») compiled outside its package and run with ShareT.java. SHARE_OUT=<folder>
# keeps the classes there, for tests/wifisend.cjs to serve a page from.
set -e; export LC_ALL=C.UTF-8
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
for f in KtShareServer KtNameSafe; do sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/$f.java" > "$D/$f.java"; done; cp "$HERE/ShareT.java" "$D/"
cd "$D"; O=${SHARE_OUT:-$D/out}; javac -encoding UTF-8 -nowarn -d "$O" KtShareServer.java KtNameSafe.java ShareT.java
java -Dfile.encoding=UTF-8 -Dsun.jnu.encoding=UTF-8 ${SHARE_ZIP:+-DkeepZip=$SHARE_ZIP} -cp "$O" ShareT
