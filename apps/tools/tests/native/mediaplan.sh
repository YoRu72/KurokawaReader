#!/bin/sh
# KtMediaPlan (what the phone is told about the player: the session's buttons, its state, the media notification and
# whether it keeps the app running) compiled outside its package and run with MediaPlanT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtMediaPlan.java" > "$D/KtMediaPlan.java"; cp "$HERE/MediaPlanT.java" "$D/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out KtMediaPlan.java MediaPlanT.java
java -Dfile.encoding=UTF-8 -cp out MediaPlanT
# (KtMediaSession compiled against mediastubs.txt — the Android signatures it uses, empty: a check of the Java itself,
# not of Android; GitHub's Android build is the real compile.)
mkdir -p "$D/b"
awk -v d="$D/b" '/^\/\/\/\/ /{ f = d "/" $2; n = split($2, p, "/"); dir = d; for (i = 1; i < n; i++) dir = dir "/" p[i]; system("mkdir -p \"" dir "\""); next } f { print > f }' "$HERE/mediastubs.txt"
cp "$D/KtMediaPlan.java" "$D/b/"; sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtMediaSession.java" > "$D/b/KtMediaSession.java"
cd "$D/b"; javac -encoding UTF-8 -nowarn -Xlint:none -d out $(find . -name '*.java')
echo "KtMediaSession: compiles against the stubs"
