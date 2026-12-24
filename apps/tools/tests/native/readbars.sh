#!/bin/sh
# KtReadBars.java itself, run on a small made-up phone (readbarsstubs.txt) as Android 8 to 15 by ReadBarsT.java: when it
# says that the system brought its bars back. A check of its logic, not of Android. Called by tests/readbars.cjs.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
awk -v d="$D" '/^\/\/\/\/ /{ f = d "/" $2; n = split($2, p, "/"); dir = d; for (i = 1; i < n; i++) dir = dir "/" p[i]; system("mkdir -p \"" dir "\""); next } f { print > f }' "$HERE/readbarsstubs.txt"
cp "${KT_READBARS:-$HERE/../../native/android/KtReadBars.java}" "$D/KtReadBars.java"; cp "$HERE/ReadBarsT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out $(find . -name '*.java'); java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp out app.kurokawa.tools.ReadBarsT
