#!/bin/sh
# The HLS downloader: KtHls compiled outside its package (KtPacks stubbed) with HlsT.java — variants, AES-128, byte ranges, disguised pieces, redirects, retries, a busy server.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); mkdir -p "$D/src/android/util" "$D/src/android/content"
echo 'package android.util; public final class Log { public static int w(String t, String m) { return 0; } public static int w(String t, String m, Throwable e) { return 0; } public static int i(String t, String m) { return 0; } public static int e(String t, String m, Throwable e) { return 0; } public static int d(String t, String m) { return 0; } }' > "$D/src/android/util/Log.java"
echo 'package android.content; public class Context {}' > "$D/src/android/content/Context.java"
sed 's/^package app.kurokawa.tools;//; s/^final class KtHls/public final class KtHls/' "$HERE/../../native/android/KtHls.java" > "$D/src/KtHls.java"
# (Stage M4: KtHlsRs — the Rust reading, absent here — and the KtCore door it asks.)
sed 's/^package app.kurokawa.tools;//; s/^final class KtHlsRs/public final class KtHlsRs/' "$HERE/../../native/android/KtHlsRs.java" > "$D/src/KtHlsRs.java"; cp "$HERE/../../native/android/KtCore.java" "$D/src/"
# (The real KrDownloader: its redirects, its reading of what passes with a wait.)
for f in KrDownloader KtNameSafe; do sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/$f.java" > "$D/src/$f.java"; done
printf 'import java.io.File; final class KtPacks { static String installed(android.content.Context c, String n) { return null; } static File ffmpegBin(android.content.Context c) { return null; } static ProcessBuilder command(android.content.Context c, File b, java.util.List<String> a) throws Exception { throw new IllegalStateException("pack:ffmpeg"); } }' > "$D/src/KtPacks.java"
cp "$HERE/HlsT.java" "$D/src/"; cd "$D"
javac -nowarn -d out src/android/util/Log.java src/android/content/Context.java src/KrDownloader.java src/KtNameSafe.java src/KtPacks.java src/KtHls.java src/KtHlsRs.java src/KtCore.java src/HlsT.java
java -cp out HlsT
