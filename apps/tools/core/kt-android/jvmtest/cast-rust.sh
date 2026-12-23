#!/bin/sh
# Casting to a television through the phone's own way, on the computer: tests/castengine.cjs (its two televisions that
# are not there) against the library built for this computer, asked through KtCore, with the TLS to a Chromecast by the
# app's KtCastTls. Needs node and openssl. Usage: sh cast-rust.sh <libkt_android.so for this computer>
set -e
SO=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); [ -f "$SO" ] || { echo "no library at $1"; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd); A="$HERE/../../../native/android"; D=$(mktemp -d)
trap 'rm -rf "$D"' EXIT
javac -encoding UTF-8 -nowarn -d "$D/out" "$A/KtCore.java" "$A/KtCastTls.java" "$HERE/CastRustT.java"
printf '#!/bin/sh\nexec java "-Dkt.core.lib=%s" -cp "%s/out" CastRustT\n' "$SO" "$D" > "$D/cli"; chmod +x "$D/cli"
KT_CAST_UNITS=/bin/true KT_CAST_CLI="$D/cli" node "$HERE/../../../tests/castengine.cjs" && echo "casting through the phone's Rust engine: all passed"
