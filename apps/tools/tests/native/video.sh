#!/bin/sh
# yt-dlp on the phone: KtVideo compiled outside its package against stand-ins of youtubedl-android (a scripted yt-dlp
# that answers late, fails or succeeds as told — never a real one, no network), Android's Context and Log, the packs and
# cookie jars, with VideoT.java: the look given up after its time with yt-dlp's process ended, a look cancelled by its
# token, the look's flags, the read page reused by the download and the automatic run with the address when that fails,
# one deliberate playlist flag, a run that really downloads (never yt-dlp's «only simulate»), and the yt-dlp file itself:
# taken from the pack when newer, the newest release fetched from a loopback server (checksum, a broken file refused),
# one update-and-retry on an extractor error, never swapped under a run. And what a video leaves behind (KtVideoFiles):
# found in its list's folder, only its own files deleted, a refused subtitle told and fetched alone.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); LIB=${KT_JARS:-$HOME/.cache/kt-test-jars}; mkdir -p "$LIB"
J=$(sh "$HERE/jsonjar.sh")
mkdir -p "$D/src/android/util" "$D/src/android/content/pm" "$D/src/kotlin/jvm/functions" "$D/src/com/yausername/youtubedl_android" "$D/src/com/yausername/ffmpeg"
echo 'package android.util; public final class Log { public static int w(String t, String m) { return 0; } public static int w(String t, String m, Throwable e) { return 0; } public static int i(String t, String m) { return 0; } public static int e(String t, String m, Throwable e) { return 0; } public static int d(String t, String m) { return 0; } }' > "$D/src/android/util/Log.java"
echo 'package android.content.pm; public class ApplicationInfo { public String nativeLibraryDir; }' > "$D/src/android/content/pm/ApplicationInfo.java"
echo 'package android.content; public class Context { public static java.io.File root; public static String libs; public java.io.File getCacheDir() { return new java.io.File(root, "cache"); } public java.io.File getNoBackupFilesDir() { return new java.io.File(root, "nobackup"); } public android.content.pm.ApplicationInfo getApplicationInfo() { android.content.pm.ApplicationInfo a = new android.content.pm.ApplicationInfo(); a.nativeLibraryDir = libs; return a; } }' > "$D/src/android/content/Context.java"
echo 'package kotlin; public final class Unit { public static final Unit INSTANCE = new Unit(); }' > "$D/src/kotlin/Unit.java"
echo 'package kotlin.jvm.functions; public interface Function3<A, B, C, R> { R invoke(A a, B b, C c); }' > "$D/src/kotlin/jvm/functions/Function3.java"
echo 'package com.yausername.ffmpeg; public class FFmpeg { static final FFmpeg I = new FFmpeg(); public static FFmpeg getInstance() { return I; } public void init(android.content.Context c) {} }' > "$D/src/com/yausername/ffmpeg/FFmpeg.java"
cat > "$D/src/com/yausername/youtubedl_android/YoutubeDLRequest.java" <<'J'
package com.yausername.youtubedl_android; import java.util.*;
public class YoutubeDLRequest { public final List<String> urls; public final List<String> opts = new ArrayList<>();
  public YoutubeDLRequest(String url) { urls = new ArrayList<>(Collections.singletonList(url)); } public YoutubeDLRequest(List<String> u) { urls = new ArrayList<>(u); }
  public YoutubeDLRequest addOption(String o) { opts.add(o); return this; } public YoutubeDLRequest addOption(String o, String v) { opts.add(o); opts.add(v); return this; }
  public List<String> buildCommand() { List<String> c = new ArrayList<>(opts); c.addAll(urls); return c; } }
J
cat > "$D/src/com/yausername/youtubedl_android/YoutubeDLResponse.java" <<'J'
package com.yausername.youtubedl_android;
public class YoutubeDLResponse { final int code; final String out, err; public YoutubeDLResponse(int c, String o, String e) { code = c; out = o; err = e; } public int getExitCode() { return code; } public String getOut() { return out; } public String getErr() { return err; } }
J
cat > "$D/src/com/yausername/youtubedl_android/YoutubeDL.java" <<'J'
package com.yausername.youtubedl_android; import java.util.*;
/** A scripted stand-in: each execute() takes the next answer (delay ms, exit code, out, err) and records the command. */
public class YoutubeDL { static final YoutubeDL I = new YoutubeDL(); public static YoutubeDL getInstance() { return I; }
  public static final Deque<Object[]> script = new ArrayDeque<>(); public static final List<List<String>> ran = Collections.synchronizedList(new ArrayList<>()); public static final List<String> destroyed = Collections.synchronizedList(new ArrayList<>());
  private final Map<String, Thread> running = new java.util.concurrent.ConcurrentHashMap<>();
  public void init(android.content.Context c) {}
  /** The yt-dlp file a `--version` is asked of: one with «broken» in it does not start. */
  public static java.io.File file = null; public static int started = 0;
  public YoutubeDLResponse execute(YoutubeDLRequest r, String id, kotlin.jvm.functions.Function3<? super Float, ? super Long, ? super String, kotlin.Unit> cb) throws Exception {
    if (r.buildCommand().contains("--version")) { started++; if (new String(java.nio.file.Files.readAllBytes(file.toPath()), "ISO-8859-1").contains("does not start")) throw new Exception("zipimport.ZipImportError: can't find module"); return new YoutubeDLResponse(0, "2025.01.01\n", ""); }
    ran.add(r.buildCommand()); Object[] s = script.isEmpty() ? new Object[] { 0, 0, "{}", "" } : script.poll();
    if (id != null) running.put(id, Thread.currentThread());
    try { Thread.sleep(((Number) s[0]).longValue()); } catch (InterruptedException e) { throw new Exception("killed"); } finally { if (id != null) running.remove(id); }
    if (cb != null) for (String l : ((String) s[2]).split("\n")) cb.invoke(0f, 0L, l);
    return new YoutubeDLResponse((Integer) s[1], (String) s[2], (String) s[3]); }
  public boolean destroyProcessById(String id) { destroyed.add(id); Thread t = running.remove(id); if (t != null) t.interrupt(); return t != null; } }
J
printf 'import java.io.File; final class KtPacks { static String installed(android.content.Context c, String n) { return "python".equals(n) ? "3.11" : null; } static File dir(android.content.Context c, String n) { return new File(android.content.Context.root, "packs/" + n); } static File ffmpegBin(android.content.Context c) { return new File(System.getProperty("ffmpeg")); } static ProcessBuilder command(android.content.Context c, File bin, java.util.List<String> a) { java.util.List<String> l = new java.util.ArrayList<>(); l.add(bin.getPath()); l.addAll(a); return new ProcessBuilder(l); } }' > "$D/src/KtPacks.java"
printf 'import java.io.File; final class KtCookies { static File disposable(android.content.Context c, String jar) throws Exception { File f = File.createTempFile("jar", ".txt"); return f; } }' > "$D/src/KtCookies.java"
echo 'final class KrDoh { static java.net.HttpURLConnection open(java.net.URL u) throws java.io.IOException { return (java.net.HttpURLConnection) u.openConnection(); } }' > "$D/src/KrDoh.java"
sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/KtYtdlp.java" > "$D/src/KtYtdlp.java"
for f in KtVideoFiles KtVideoLive KtVideoNext KtYtdlpKeep KtVideoArchive KtCaptions; do sed 's/^package app.kurokawa.tools;//' "$HERE/../../native/android/$f.java" > "$D/src/$f.java"; done
sed 's/^package app.kurokawa.tools;//; s/^final class KtVideo/public final class KtVideo/' "$HERE/../../native/android/KtVideo.java" > "$D/src/KtVideo.java"
cp "$HERE/VideoT.java" "$D/src/"; cd "$D"
javac -encoding UTF-8 -nowarn -cp "$J" -d out $(find src -name '*.java')
# (File names in Arabic: Java writes them only where the system speaks UTF-8.)
# (ffmpeg's stand-in: what the inputs hold, one after the other, in the file asked for; a name with «bad» in it fails.)
cat > "$D/ffmpeg" <<'F'
#!/bin/sh
i=""; for a; do [ "$p" = -i ] && i="$i
$a"; p="$a"; done; case "$i" in *wait*) while :; do sleep 0.2; done;; *bad*) echo "Invalid data"; exit 1;; esac
: > "$p"; printf '%s\n' "$i" | while IFS= read -r f; do [ -n "$f" ] && cat "$f" >> "$p"; done; exit 0
F
chmod +x "$D/ffmpeg"
LC_ALL=C.UTF-8 java -Dffmpeg="$D/ffmpeg" -Dcases="$HERE/../../core/kt-core/src" -cp "out:$J" VideoT "$@"
