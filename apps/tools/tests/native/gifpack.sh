#!/bin/sh
# Tools 0.24: the phone's half of the High-quality GIF add-on — KtGifPackPlan (pure Java, the class the app ships) on
# the cases shared with the page's twin and the shell's Rust (tests/data/gifpack-cases.txt). No Android, no program run.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d)
A="$HERE/../../native/android"; mkdir -p "$D/src"
sed "s/^package app.kurokawa.tools;//; s/^final class KtGifPackPlan/public final class KtGifPackPlan/; s/^    static /    public static /" "$A/KtGifPackPlan.java" > "$D/src/KtGifPackPlan.java"
cp "$HERE/GifPackT.java" "$D/src/"
cd "$D"; javac -encoding UTF-8 -nowarn -d out src/*.java
s=0; java -cp out GifPackT "$HERE/../data/gifpack-cases.txt" || s=$?; rm -rf "$D"; exit $s
