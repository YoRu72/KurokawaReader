#!/bin/sh
# A site's page on the phone (KtMangaPageActivity): when its reader is through. KtMangaPass compiled outside its package and run with MangaPassT.java.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtMangaPass.java" > "$D/KtMangaPass.java"
cp "$HERE/MangaPassT.java" "$D/"; cd "$D"
javac -encoding UTF-8 -nowarn -d out KtMangaPass.java MangaPassT.java
java -Dfile.encoding=UTF-8 -cp out MangaPassT
