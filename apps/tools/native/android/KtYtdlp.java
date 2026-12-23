package app.kurokawa.tools;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The phone's yt-dlp file itself: which version it is, and the newest one fetched. youtubedl-android's own updater is
 * not used: it asks GitHub's API (60 questions an hour for everyone behind one mobile address), checks no checksum,
 * empties the folder before the new file is there, and on any failure puts the APK's placeholder in its place — a file
 * that «runs», answers nothing and looks like an empty page. Here the release's SHA2-256SUMS says whether there is a
 * newer one, the file is checked against it and read before it takes the old one's place in one rename.
 * No Android class: tests/native/video.sh runs it on a computer.
 */
final class KtYtdlp {
    private KtYtdlp() {}
    /** The newest release's files (a loopback server in the test). */
    static String BASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
    static final String ASSET = "yt-dlp";
    /** youtubedl-android always passes --js-runtimes, which yt-dlp knows since this release: an older one refuses every run. */
    static final String OLDEST = "2025.11.12";
    interface Open { HttpURLConnection open(URL u) throws IOException; }

    private static volatile String[] kept = { null, null };   // (key and version together: two runs ask at once)
    /** The version inside a yt-dlp file (a «#!» line, then a zip: yt_dlp/version.py); null when it is not one. */
    static String versionOf(File f) {
        if (f == null || !f.isFile() || f.length() < 100_000) return null;
        String key = f.getPath() + "|" + f.length() + "|" + f.lastModified(); String[] k = kept;
        if (key.equals(k[0])) return k[1];
        String v = readVersion(f); kept = new String[] { key, v }; return v;
    }
    private static final Pattern VERSION = Pattern.compile("__version__\\s*=\\s*['\"]([\\d.]+)['\"]");
    private static String readVersion(File f) {
        try (BufferedInputStream in = new BufferedInputStream(new FileInputStream(f), 1 << 16)) {
            in.mark(512); int a = in.read(), b = in.read();
            if (a == '#' && b == '!') { int c, n = 0; while ((c = in.read()) != '\n') if (c < 0 || ++n > 400) return null; } else if (a == 'P' && b == 'K') in.reset(); else return null;
            ZipInputStream z = new ZipInputStream(in); ZipEntry e; byte[] buf = new byte[8192]; int n;
            while ((e = z.getNextEntry()) != null) if ("yt_dlp/version.py".equals(e.getName())) {
                ByteArrayOutputStream o = new ByteArrayOutputStream(); while ((n = z.read(buf)) > 0) o.write(buf, 0, n);
                Matcher m = VERSION.matcher(new String(o.toByteArray(), StandardCharsets.UTF_8)); return m.find() ? m.group(1) : null;
            }
        } catch (IOException | IllegalArgumentException e) { /* not a yt-dlp */ }
        return null;
    }
    /** Dated versions compared number by number (2026.03.17 &lt; 2026.12.6). */
    static boolean older(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) { int p = i < x.length ? num(x[i]) : 0, q = i < y.length ? num(y[i]) : 0; if (p != q) return p < q; }
        return false;
    }
    private static int num(String s) { try { return Integer.parseInt(s); } catch (NumberFormatException e) { return 0; } }
    /** How many days ago a version was made (its name is its date); a large number when it cannot be told. */
    static long ageDays(String v, long nowMs) {
        try { String[] p = v.split("\\."); java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC")); c.clear(); c.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2])); return (nowMs - c.getTimeInMillis()) / 86_400_000L; } catch (RuntimeException e) { return 100_000; }
    }
    /** The checksum SHA2-256SUMS gives a file, or null. */
    static String sumFor(String sums, String name) { for (String l : sums.split("\n")) { String[] p = l.trim().split("\\s+"); if (p.length == 2 && p[1].equals(name) && p[0].matches("[0-9a-fA-F]{64}")) return p[0].toLowerCase(java.util.Locale.ROOT); } return null; }
    static String sha256(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) { MessageDigest md = MessageDigest.getInstance("SHA-256"); byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) md.update(b, 0, n); StringBuilder s = new StringBuilder(); for (byte x : md.digest()) s.append(String.format("%02x", x)); return s.toString(); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IOException(e); }
    }
    static void copy(File from, File to) throws IOException {
        File d = to.getParentFile(); if (d != null) d.mkdirs(); File tmp = new File(to.getPath() + ".part");
        try (InputStream in = new FileInputStream(from); OutputStream out = new FileOutputStream(tmp)) { byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); }
        if (!tmp.renameTo(to)) { tmp.delete(); throw new IOException("yt-dlp: could not be put in place"); }
    }
    private static HttpURLConnection get(URL u, Open net) throws IOException {
        for (int hop = 0; hop < 8; hop++) {
            HttpURLConnection c = net.open(u); c.setInstanceFollowRedirects(false); c.setConnectTimeout(15_000); c.setReadTimeout(30_000); c.setRequestProperty("User-Agent", "KurokawaTools");
            int code = c.getResponseCode(); if (code == 200) return c;
            String to = c.getHeaderField("Location"); c.disconnect(); if (code < 300 || code >= 400 || to == null) throw new IOException("HTTP " + code);
            u = new URL(u, to);
        }
        throw new IOException("too many redirects");
    }
    /** The newest release fetched into `next` when it is newer than `now` → its version; null when `now` is the newest.
     *  Three tries (a weak link); throws with the last reason. */
    static synchronized String fetchNewer(File now, File next, Open net) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            if (attempt > 0) try { Thread.sleep(1500L * attempt); } catch (InterruptedException e) { throw new java.io.InterruptedIOException("cancelled"); }
            File part = new File(next.getPath() + ".part");
            try {
                String sums; HttpURLConnection c = get(new URL(BASE + "/SHA2-256SUMS"), net);
                try (InputStream in = c.getInputStream()) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n; while ((n = in.read(b)) > 0 && o.size() < (1 << 20)) o.write(b, 0, n); sums = new String(o.toByteArray(), StandardCharsets.UTF_8); } finally { c.disconnect(); }
                String want = sumFor(sums, ASSET); if (want == null) throw new IOException("no checksum for yt-dlp in the release");
                String have = versionOf(now); if (have != null && want.equals(sha256(now))) return null;
                next.getParentFile().mkdirs(); c = get(new URL(BASE + "/" + ASSET), net);
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) { byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); } finally { c.disconnect(); }
                if (!want.equals(sha256(part))) throw new IOException("checksum");
                String v = readVersion(part); if (v == null) throw new IOException("the file fetched is not yt-dlp");
                if (have != null && !older(have, v)) return null;   // (never back to an older one)
                if (!part.renameTo(next)) throw new IOException("yt-dlp: could not be put in place");
                return v;
            } catch (IOException e) { last = e; } finally { part.delete(); }
        }
        throw last;
    }
}
