#!/bin/sh
# The phone's mpv decisions with no Android in them: KtMpvPure (the class the app ships) compiled outside its package
# with MpvPureT.java, against org.json (jsonjar.sh) — the profile and rendering API mpv is made with, the shaders pack
# unpacked, the codec screen's sorting. No Android, no mpv.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); J=$(sh "$HERE/jsonjar.sh")
A="$HERE/../../native/android"; mkdir -p "$D/src"
sed "s/^package app.kurokawa.tools;//; s/^final class KtMpvPure/public final class KtMpvPure/; s/^    static /    public static /" "$A/KtMpvPure.java" > "$D/src/KtMpvPure.java"
cp "$HERE/MpvPureT.java" "$D/src/"
cd "$D"; javac -encoding UTF-8 -nowarn -cp "$J" -d out src/*.java
s=0; java -cp "out:$J" MpvPureT || s=$?; rm -rf "$D"; exit $s
