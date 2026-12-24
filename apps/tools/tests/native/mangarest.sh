#!/bin/sh
# When the manga engine's process is let go (KtMangaService.Rest): that one class, cut out of its file and run with MangaRestT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed -n '/^    static final class Rest {/,/^    }/p' "$HERE/../../native/android/KtMangaService.java" | sed '1s/static final class/public final class/' > "$D/Rest.java"
cp "$HERE/MangaRestT.java" "$D/"; cd "$D"
javac -encoding UTF-8 -nowarn -d out Rest.java MangaRestT.java
java -Dfile.encoding=UTF-8 -cp out MangaRestT
