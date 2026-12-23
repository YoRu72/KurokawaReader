#!/usr/bin/env bash
# preflight.yml «Android drive (manga in the real app)»: everything the drive needs, made on the runner.
#   mangadrive-prep.sh pack <temp>             the engine pack of this commit, as a release has it, and the made-up
#                                              repository: <temp>/manga/{packs,repo}, and a certificate of its own
#   mangadrive-prep.sh trust <temp> <android>  the Android project (after «cap add android» and the overlay) made to trust
#                                              that certificate, in its debug build only: nothing of it is in a release
# Needs ANDROID_HOME with platform 35 and build-tools, JDK 21 and Gradle 8.14 («pack»).
set -euo pipefail
what="$1"; T="$2/manga"; TOOLS="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; K="$TOOLS/core/kt-manga"
if [ "$what" = trust ]; then
  d="$3/app/src/debug"; mkdir -p "$d/res/xml" "$d/res/raw"; cp "$T/ca.pem" "$d/res/raw/kt_drive_ca.pem"
  cat > "$d/res/xml/kt_drive_net.xml" <<'X'
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="true"/>
  <debug-overrides><trust-anchors><certificates src="@raw/kt_drive_ca"/><certificates src="system"/></trust-anchors></debug-overrides>
</network-security-config>
X
  cat > "$d/AndroidManifest.xml" <<'X'
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:networkSecurityConfig="@xml/kt_drive_net"/></manifest>
X
  exit 0
fi
mkdir -p "$T/packs"
if [ ! -d "${KT_PACK:-}" ]; then
  # (Once more after a pause: Maven's servers now and then say that a file they have is not there.)
  make() { gradle -p "$K/engine-android" pack :kt-manga:testext:driveJar --console=plain --no-daemon; }; make || { sleep 60; make; }
  KT_PACK="$K/engine-android/build/pack"
fi
python3 "$TOOLS/scripts/mangapack.py" phone "$KT_PACK" "$ANDROID_HOME/platforms/android-35/data/api-versions.xml" "$T/made"
mv "$T"/made/*.zip "$T/packs/"
python3 - "$T" <<'P'
import glob, json, sys
t = sys.argv[1]; part = json.load(open(glob.glob(f"{t}/made/*.packpart.json")[0]))
json.dump({"version": next(iter(part.values()))["version"], "packs": {"manga": part}}, open(f"{t}/packs/KurokawaTools-packs.json", "w"), indent=1); print(json.dumps(part, indent=1))
P
# (What the compiler for a phone looks up beside the extensions' own classes.)
jars=$({ ls "$K"/{source-api,androidx-shim}/build/libs/*.jar 2>/dev/null || true; } | paste -sd:)
python3 "$TOOLS/tests/drive/mangaext.py" "$K/testext/build/libs/testext-drive.jar" "$jars" "$T/repo"
cd "$T"
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Test drive only" -keyout ca.key -out ca.pem -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=127.0.0.1" -keyout site.key -out site.csr 2>/dev/null
printf 'subjectAltName=IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > site.ext
openssl x509 -req -in site.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 30 -extfile site.ext -out site.pem 2>/dev/null
rm -f ca.key ca.srl site.csr site.ext; ls -la "$T" "$T/packs" "$T/repo/apk"
