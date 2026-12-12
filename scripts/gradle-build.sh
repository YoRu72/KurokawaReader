#!/usr/bin/env bash
# Runs a Gradle build of the Android project in the current folder and tries it ONCE more, after a pause, only when it
# failed while downloading what it depends on (Maven Central answered 429 once; a time-out, a reset connection, a 5xx).
# Any other failure — a compile error, R8, a test — fails at once, never retried. The whole output goes to <log> (both
# attempts); stdout gets it too, for the caller's own filter.
#
#   bash scripts/gradle-build.sh <log> <gradle task and options...>
#
# Gradle keeps what the first attempt downloaded (~/.gradle, also kept between runs by actions/setup-java's «cache: gradle»),
# so the second attempt only fetches what is missing.
set -uo pipefail
log=$1; shift
PAUSE=${GRADLE_RETRY_PAUSE:-60}
# (the lines Gradle writes when a download, not the build, failed)
NET='Could not (GET|HEAD|download|resolve|transfer)|Received status code (429|5[0-9][0-9])|Too Many Requests|Read timed out|Connect timed out|Connection reset|Remote host terminated the handshake|Premature end of Content-Length'
./gradlew "$@" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
if [ "$code" != 0 ] && grep -qE "$NET" "$log"; then
  echo "::warning::Gradle failed while downloading its dependencies ($(grep -oE "$NET" "$log" | head -n 1)); trying once more in ${PAUSE} s"
  sleep "$PAUSE"
  ./gradlew "$@" 2>&1 | tee -a "$log"
  code=${PIPESTATUS[0]}
fi
exit "$code"
