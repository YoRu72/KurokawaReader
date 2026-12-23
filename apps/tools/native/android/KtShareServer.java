package app.kurokawa.tools;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.CRC32;

/**
 * «Share over Wi-Fi»: the server and its rules, without Android (KtShare gives it the files and the notification), so
 * tests/native/share.sh runs the very same one on a computer. The rules are the twin of the computer's sharelogic.rs,
 * the server of wifisend.rs. The idea of one page with Play, Download, «Download all» and sending back is REX Player's
 * web share (Apache-2.0, feature/webshare); nothing of it is copied.
 *
 * Under a random key: the page, each file by its number in the list (to keep or to show, with ranges), all of them as
 * one ZIP written while it is sent, and — only while the switch in the app is on — a file sent back into one folder.
 * A name from the other device loses its folders first, a taken name gets a number, nothing is written over.
 */
final class KtShareServer {
    static final long IDLE_STOP_MS = 30 * 60 * 1000L; static final int FILES_MAX = 5000, HEAD_MAX = 16 * 1024, CONN_MAX = 32; static final long KEEP_FREE = 64L << 20;

    /** One file of the share: its name with its folder («Show/01.mkv»), read from any place. */
    abstract static class Src {
        final String label; Src(String label) { this.label = label; }
        abstract long size(); abstract InputStream open(long from) throws IOException;
        long modified() { return System.currentTimeMillis(); }
        String name() { return label.substring(label.lastIndexOf('/') + 1); }
    }
    static final class OfFile extends Src {
        final File file; OfFile(File f, String label) { super(label); file = f; }
        @Override long size() { return file.length(); }
        @Override long modified() { return file.lastModified(); }
        @Override InputStream open(long from) throws IOException { FileInputStream in = new FileInputStream(file); if (from > 0) { try { in.getChannel().position(from); } catch (IOException e) { in.close(); throw e; } } return in; }
    }
    /** A file, or a folder's files with the folder's name in front (hidden ones and links out of it left alone). */
    static void collect(File f, String label, List<Src> out, int depth) {
        if (out.size() >= FILES_MAX) return;
        if (f.isFile() && f.canRead()) { out.add(new OfFile(f, label)); return; }
        File[] kids = depth > 16 ? null : f.listFiles(); if (kids == null) return;
        Arrays.sort(kids, (a, b) -> a.getName().compareToIgnoreCase(b.getName())); String here; try { here = f.getCanonicalPath(); } catch (IOException e) { return; }
        for (File k : kids) { if (k.getName().startsWith(".")) continue; try { if (!k.getCanonicalPath().equals(here + File.separator + k.getName())) continue; } catch (IOException e) { continue; } collect(k, label + "/" + k.getName(), out, depth + 1); }
    }

    /** What the app hears: a file came in. */
    interface Kept { void kept(File f); }

    final String key; private final ServerSocket server; private final long idleMs; private final Set<Socket> open = Collections.synchronizedSet(new HashSet<>()); private final Set<String> guests = Collections.synchronizedSet(new HashSet<>());
    private volatile Src[] files; private volatile boolean alive = true, idle = false; private volatile long last = System.nanoTime();
    volatile String page = PLAIN; volatile String[] units = { "B", "KB", "MB", "GB", "TB" }; volatile boolean upload = false; volatile File into; volatile Kept kept;
    private final java.util.concurrent.atomic.AtomicLong sent = new java.util.concurrent.atomic.AtomicLong(), received = new java.util.concurrent.atomic.AtomicLong(); private final java.util.concurrent.atomic.AtomicInteger got = new java.util.concurrent.atomic.AtomicInteger();

    KtShareServer(List<Src> files, long idleMs) throws IOException {
        if (files.isEmpty()) throw new IOException("no files");
        this.files = files.toArray(new Src[0]); this.idleMs = idleMs;
        byte[] rnd = new byte[6]; new java.security.SecureRandom().nextBytes(rnd); StringBuilder k = new StringBuilder(); for (byte b : rnd) k.append(String.format("%02x", b)); key = k.toString();
        server = new ServerSocket(0, 16, InetAddress.getByName("0.0.0.0")); server.setSoTimeout((int) Math.max(50, Math.min(5000, idleMs / 4)));
        Thread t = new Thread(this::accept, "kt-share-accept"); t.setDaemon(true); t.start();
    }
    private void accept() {
        while (alive) {
            try {
                Socket s = server.accept(); if (open.size() >= CONN_MAX) { s.close(); continue; }
                open.add(s); if (!alive) { s.close(); break; }
                Thread t = new Thread(() -> { try { serve(s); } catch (Exception ignored) { /* the other side left */ } finally { open.remove(s); try { s.close(); } catch (IOException ignored) {} } }, "kt-share"); t.setDaemon(true); t.start();
            } catch (SocketTimeoutException e) { /* time to look at the clock */ } catch (IOException e) { break; }
            if (alive && (System.nanoTime() - last) / 1000000L > idleMs) { idle = true; stop(); }
        }
        stop();
    }
    /** Ended at once, whatever is on its way. */
    void stop() { alive = false; try { server.close(); } catch (IOException ignored) {} List<Socket> l; synchronized (open) { l = new ArrayList<>(open); } for (Socket s : l) try { s.close(); } catch (IOException ignored) {} }
    boolean running() { return alive; } boolean endedIdle() { return idle; } int port() { return server.getLocalPort(); }
    int count() { return files.length; } long total() { long n = 0; for (Src f : files) n += Math.max(0, f.size()); return n; }
    long sentBytes() { return sent.get(); } long receivedBytes() { return received.get(); } int gotFiles() { return got.get(); } int guestCount() { return guests.size(); }
    /** More files in the same share: its address stays. */
    synchronized void add(List<Src> more) { List<Src> l = new ArrayList<>(Arrays.asList(files)); for (Src m : more) if (l.size() < FILES_MAX) l.add(m); files = l.toArray(new Src[0]); last = System.nanoTime(); }

    /* ---------- the rules (sharelogic.rs) ---------- */

    static final int R_NOT_FOUND = 0, R_SLASH = 1, R_PAGE = 2, R_FILE = 3, R_VIEW = 4, R_ZIP = 5, R_STATE = 6, R_UPLOAD = 7, R_MISSING = 8;
    /** What an address asks for: { one of R_…, the file's number }. */
    static int[] route(String target, String key, int count) {
        String p = decode(target.split("[?#]", 2)[0]); if (p == null || !p.startsWith("/")) return new int[] { R_NOT_FOUND, 0 };
        String rest = p.substring(1); int i = rest.indexOf('/'); String k = i < 0 ? rest : rest.substring(0, i);
        if (key.isEmpty() || !java.security.MessageDigest.isEqual(k.getBytes(StandardCharsets.UTF_8), key.getBytes(StandardCharsets.UTF_8))) return new int[] { R_NOT_FOUND, 0 };
        if (i < 0) return new int[] { R_SLASH, 0 };
        String after = rest.substring(i + 1); if (after.isEmpty() || after.equals("index.html")) return new int[] { R_PAGE, 0 };
        String[] seg = after.split("/", -1); int[] missing = { R_MISSING, 0 };
        for (String s : seg) if (s.equals("..") || s.equals(".")) return missing;
        if (after.contains("//") || after.indexOf('\\') >= 0) return missing;
        if (seg.length == 1 && seg[0].equals("s")) return new int[] { R_STATE, 0 };
        if (seg.length == 1 && seg[0].equals("u")) return new int[] { R_UPLOAD, 0 };
        if (seg.length == 2 && seg[0].equals("z")) return new int[] { R_ZIP, 0 };
        if (seg.length >= 3 && (seg[0].equals("d") || seg[0].equals("v")) && seg[1].matches("[0-9]{1,6}")) { int n = Integer.parseInt(seg[1]); if (n < count) return new int[] { seg[0].equals("d") ? R_FILE : R_VIEW, n }; }
        return missing;
    }
    static String query(String target, String name) {
        int q = target.indexOf('?'); if (q < 0) return null;
        for (String kv : target.substring(q + 1).split("#", 2)[0].split("&")) { int i = kv.indexOf('='); if (i > 0 && kv.substring(0, i).equals(name)) return decode(kv.substring(i + 1).replace('+', ' ')); }
        return null;
    }
    /** Percent-decoding, UTF-8; null when broken or holding a NUL. */
    static String decode(String s) {
        byte[] b = s.getBytes(StandardCharsets.UTF_8); ByteArrayOutputStream o = new ByteArrayOutputStream(b.length);
        for (int i = 0; i < b.length; i++) {
            int c = b[i]; if (c == '%') { if (i + 2 >= b.length) return null; int hi = hex(b[i + 1]), lo = hex(b[i + 2]); if (hi < 0 || lo < 0) return null; c = hi * 16 + lo; i += 2; }
            if (c == 0) return null; o.write(c);
        }
        try { return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(o.toByteArray())).toString(); } catch (CharacterCodingException e) { return null; }
    }
    private static int hex(int c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; }
    /** encodeURIComponent. */
    static String encode(String s) {
        StringBuilder o = new StringBuilder();
        for (byte x : s.getBytes(StandardCharsets.UTF_8)) { int c = x & 255; if ((c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c < 128 && "-_.!~*'()".indexOf(c) >= 0)) o.append((char) c); else o.append(String.format("%%%02X", c)); }
        return o.toString();
    }
    static String esc(String s) { return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&#39;"); }
    private static String ext(String name) { String b = name.substring(name.lastIndexOf('/') + 1); int i = b.lastIndexOf('.'); return i > 0 ? b.substring(i + 1).toLowerCase(Locale.ROOT) : ""; }
    /** What a browser shows by itself: «play», «open», or nothing. */
    static String shownAs(String name) {
        switch (ext(name)) { case "mp4": case "m4v": case "webm": case "mp3": case "m4a": return "play"; case "jpg": case "jpeg": case "png": case "gif": case "webp": case "avif": return "open"; default: return ""; }
    }
    static String shownType(String name) {
        switch (ext(name)) { case "mp4": case "m4v": return "video/mp4"; case "webm": return "video/webm"; case "mp3": return "audio/mpeg"; case "m4a": return "audio/mp4"; case "jpg": case "jpeg": return "image/jpeg"; case "png": return "image/png"; case "gif": return "image/gif"; case "webp": return "image/webp"; case "avif": return "image/avif"; default: return "application/octet-stream"; }
    }
    static String sizeText(long n, String[] units) {
        String[] plain = { "B", "KB", "MB", "GB", "TB" }; if (n < 1024) return n + " " + (units.length > 0 ? units[0] : plain[0]);
        double v = n / 1024.0; int i = 1; while (v >= 1024 && i < 4) { v /= 1024; i++; } return String.format(Locale.US, v < 10 ? "%.1f %s" : "%.0f %s", v, units.length > i ? units[i] : plain[i]);
    }

    /** The page when the app gave none. */
    static final String PLAIN = "<!doctype html><meta charset=utf-8><title>Kurokawa Tools</title><!--row--><p><a href='{{get}}'>{{name}}</a> {{size}}</p><!--/row-->";
    private static String[] cut(String t, String mark) {
        String a = "<!--" + mark + "-->", z = "<!--/" + mark + "-->"; int i = t.indexOf(a); if (i < 0) return null; int j = t.indexOf(z, i + a.length()); if (j < 0) return null;
        return new String[] { t.substring(0, i), t.substring(i + a.length(), j), t.substring(j + z.length()) };
    }
    private static String part(String t, String mark, boolean keep) { StringBuilder o = new StringBuilder(); for (String[] c; (c = cut(t, mark)) != null; t = c[2]) { o.append(c[0]); if (keep) o.append(c[1]); } return o.append(t).toString(); }
    /** Every {{name}} replaced once; what is put in is not read again. */
    private static String fill(String t, Map<String, String> vals) {
        StringBuilder o = new StringBuilder(); int at = 0;
        for (int i; (i = t.indexOf("{{", at)) >= 0; ) { o.append(t, at, i); int j = t.indexOf("}}", i + 2); if (j < 0) { at = i + 2; continue; } String v = vals.get(t.substring(i + 2, j)); if (v != null) o.append(v); at = j + 2; }
        return o.append(t, at, t.length()).toString();
    }
    /** The app's page (src/downloads/wifiPage.ts) with these files in it: the marks are told in sharelogic.rs. */
    static String page(String tpl, List<String> labels, long[] sizes, String[] units, boolean upload) {
        String t = part(tpl, "many", labels.size() > 1); long total = 0; for (long s : sizes) total += s;
        Map<String, String> whole = new LinkedHashMap<>(); whole.put("count", String.valueOf(labels.size())); whole.put("total", sizeText(total, units)); whole.put("up", upload ? "1" : "0"); whole.put("zip", "z/" + esc(encode(zipName(labels))));
        String[] c = cut(t, "row"); if (c == null) return fill(t, whole); StringBuilder o = new StringBuilder(fill(c[0], whole));
        for (int i = 0; i < labels.size(); i++) {
            String l = labels.get(i); int k = l.lastIndexOf('/'); String dir = k < 0 ? "" : l.substring(0, k), name = l.substring(k + 1), kind = shownAs(name), end = esc(encode(name));
            Map<String, String> v = new LinkedHashMap<>(); v.put("i", String.valueOf(i)); v.put("name", esc(name)); v.put("dir", esc(dir)); v.put("size", sizeText(sizes[i], units)); v.put("get", "d/" + i + "/" + end); v.put("view", "v/" + i + "/" + end);
            o.append(fill(part(part(part(c[1], "dir", !dir.isEmpty()), "play", kind.equals("play")), "open", kind.equals("open")), v));
        }
        return o.append(fill(c[2], whole)).toString();
    }

    private static String plain(String part) { KtNameSafe.Verdict v = KtNameSafe.nameRule(part, KtNameSafe.platform("windows")); return v.refused() || v.out.isEmpty() ? "file" : v.out; }
    /** The name a file sent back is kept under: its folders cut off, no dot in front, nothing that turns the reading direction. */
    static String keptName(String raw) {
        String b = raw == null ? "" : raw.substring(Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1); StringBuilder o = new StringBuilder();
        for (int i = 0; i < b.length(); ) { int c = b.codePointAt(i); i += Character.charCount(c); if (c != 0 && !KtNameSafe.bidi(c)) o.appendCodePoint(c); }
        // (239 bytes: what a phone's or Linux's file system holds, with room for a number and the ending while it is written.)
        String n = plain(o.toString().trim().replaceFirst("^\\.+", "").trim()); return KtNameSafe.measure(n, false) <= 239 ? n : KtNameSafe.cutName(n, 239, false).replaceFirst("[. ]+$", "");
    }
    static String numbered(String name, int n) { int i = name.lastIndexOf('.'); return i > 0 ? name.substring(0, i) + " (" + n + ")" + name.substring(i) : name + " (" + n + ")"; }
    /** The names inside the ZIP: folders kept, every part one that any system can hold, no two alike (whatever their case). */
    static List<String> zipNames(List<String> labels) {
        List<String> out = new ArrayList<>(); Set<String> seen = new HashSet<>();
        for (String l : labels) {
            StringBuilder dir = new StringBuilder(); String base = null; for (String p : l.split("/")) { if (p.isEmpty() || p.equals(".") || p.equals("..")) continue; if (base != null) dir.append(base).append('/'); base = plain(p); }
            if (base == null) base = "file"; String name = dir + base; for (int n = 2; !seen.add(name.toLowerCase(Locale.ROOT)); n++) name = dir + numbered(base, n);
            out.add(name);
        }
        return out;
    }
    /** The ZIP's own name: the folder's when all is out of one, else the app's. */
    static String zipName(List<String> labels) {
        String top = null; for (String l : labels) { int i = l.indexOf('/'); String t = i < 0 ? null : l.substring(0, i); if (t == null || (top != null && !top.equals(t))) return "Kurokawa.zip"; top = t; }
        return top == null ? "Kurokawa.zip" : plain(top) + ".zip";
    }

    /* ---------- the ZIP, written while it is sent: stored, each checksum after its file, ZIP64 where 4 GB needs it (sharelogic.rs says why) ---------- */
    static final long BIG = 0xffffffffL; private static final int FLAGS = 0x0808;
    static final class ZipFile { final byte[] name; final long size; final int when; int crc; long at; ZipFile(String name, long size, int when) { this.name = name.getBytes(StandardCharsets.UTF_8); this.size = size; this.when = when; } }
    private static final class W extends ByteArrayOutputStream {
        W n(long v, int bytes) { for (int i = 0; i < bytes; i++) write((int) (v >>> (8 * i)) & 255); return this; }
        W raw(byte[] b) { write(b, 0, b.length); return this; }
    }
    static int dosTime(long ms, java.util.TimeZone tz) {
        java.util.Calendar c = java.util.Calendar.getInstance(tz, Locale.ROOT); c.setTimeInMillis(ms); int y = c.get(java.util.Calendar.YEAR); if (y < 1980) return (1 << 21) | (1 << 16);
        return (Math.min(y - 1980, 127) << 25) | ((c.get(java.util.Calendar.MONTH) + 1) << 21) | (c.get(java.util.Calendar.DAY_OF_MONTH) << 16) | (c.get(java.util.Calendar.HOUR_OF_DAY) << 11) | (c.get(java.util.Calendar.MINUTE) << 5) | (c.get(java.util.Calendar.SECOND) / 2);
    }
    static byte[] zipHead(ZipFile f) {
        boolean big = f.size >= BIG; W w = new W(); w.n(0x04034b50, 4).n(big ? 45 : 20, 2).n(FLAGS, 2).n(0, 2).n(f.when, 4).n(0, 4).n(big ? BIG : 0, 4).n(big ? BIG : 0, 4).n(f.name.length, 2).n(big ? 20 : 0, 2).raw(f.name);
        if (big) w.n(1, 2).n(16, 2).n(0, 8).n(0, 8); return w.toByteArray();
    }
    static byte[] zipAfter(ZipFile f) { int n = f.size >= BIG ? 8 : 4; return new W().n(0x08074b50, 4).n(f.crc, 4).n(f.size, n).n(f.size, n).toByteArray(); }
    static byte[] zipLine(ZipFile f) {
        boolean big = f.size >= BIG, far = f.at >= BIG; int more = (big ? 16 : 0) + (far ? 8 : 0); W w = new W();
        w.n(0x02014b50, 4).n(0x032d, 2).n(more > 0 ? 45 : 20, 2).n(FLAGS, 2).n(0, 2).n(f.when, 4).n(f.crc, 4).n(big ? BIG : f.size, 4).n(big ? BIG : f.size, 4).n(f.name.length, 2).n(more > 0 ? more + 4 : 0, 2).n(0, 6).n(0x81a40000L, 4).n(far ? BIG : f.at, 4).raw(f.name);
        if (more > 0) w.n(1, 2).n(more, 2); if (big) w.n(f.size, 8).n(f.size, 8); if (far) w.n(f.at, 8); return w.toByteArray();
    }
    static byte[] zipEnd(long count, long len, long at) {
        W w = new W(); if (count >= 0xffff || len >= BIG || at >= BIG) w.n(0x06064b50, 4).n(44, 8).n(0x032d, 2).n(45, 2).n(0, 8).n(count, 8).n(count, 8).n(len, 8).n(at, 8).n(0x07064b50, 4).n(0, 4).n(at + len, 8).n(1, 4);
        return w.n(0x06054b50, 4).n(0, 4).n(Math.min(count, 0xffff), 2).n(Math.min(count, 0xffff), 2).n(Math.min(len, BIG), 4).n(Math.min(at, BIG), 4).n(0, 2).toByteArray();
    }
    /** How long the whole ZIP will be; each file's place is written into it. */
    static long zipPlan(List<ZipFile> files) { long at = 0, list = 0; for (ZipFile f : files) { f.at = at; at += zipHead(f).length + f.size + zipAfter(f).length; list += zipLine(f).length; } return at + list + zipEnd(files.size(), list, at).length; }

    /* ---------- the server ---------- */

    private static String readLine(InputStream in, int[] left) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream(); int c; while ((c = in.read()) >= 0 && c != '\n') { if (--left[0] < 0) throw new IOException("head"); if (c != '\r') b.write(c); }
        return c < 0 && b.size() == 0 ? null : new String(b.toByteArray(), StandardCharsets.UTF_8);
    }
    private static void head(OutputStream out, String status, String type, long len, String extra) throws IOException {
        out.write(("HTTP/1.1 " + status + "\r\n" + (type == null ? "" : "Content-Type: " + type + "\r\n") + "Content-Length: " + len + "\r\n" + (extra == null ? "" : extra) + "X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
    }
    private static void answer(OutputStream out, String status, String type, byte[] body, boolean only, String extra) throws IOException { head(out, status, type, body.length, extra); if (!only) out.write(body); out.flush(); }
    private static final byte[] NONE = new byte[0];
    private static final String FRESH = "Cache-Control: no-store\r\n", CLOSED = "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'\r\n";
    /** The rest of a body nobody wants, read so that the other side hears the answer (at most 4 MB of it). */
    private static void drain(Socket s, InputStream in, OutputStream out) { try { out.flush(); s.shutdownOutput(); s.setSoTimeout(500); byte[] b = new byte[1 << 14]; int left = 4 << 20; while (left > 0) { int n = in.read(b); if (n < 0) break; left -= n; } } catch (IOException ignored) {} }

    private void serve(Socket s) throws IOException {
        s.setSoTimeout(30000); InputStream in = new BufferedInputStream(s.getInputStream(), 1 << 16); OutputStream out = new BufferedOutputStream(s.getOutputStream(), 1 << 16);
        int[] left = { HEAD_MAX }; String line; Map<String, String> h = new LinkedHashMap<>();
        try { line = readLine(in, left); if (line == null) return; for (String l; (l = readLine(in, left)) != null && !l.isEmpty(); ) { int i = l.indexOf(':'); if (i > 0 && h.size() < 100) h.put(l.substring(0, i).trim().toLowerCase(Locale.ROOT), l.substring(i + 1).trim()); } }
        catch (IOException e) { answer(out, "400 Bad Request", null, NONE, false, null); drain(s, in, out); return; }
        String[] req = line.split(" "); if (req.length != 3 || !req[2].startsWith("HTTP/1.")) { answer(out, "400 Bad Request", null, NONE, false, null); return; }
        Src[] list = files; int[] r = route(req[1], key, list.length); boolean only = req[0].equals("HEAD");
        if (r[0] == R_NOT_FOUND) { answer(out, "404 Not Found", null, NONE, only, null); drain(s, in, out); return; }
        // (The open page asks every few seconds: that alone does not keep a share going.)
        if (r[0] != R_STATE) { last = System.nanoTime(); guests.add(s.getInetAddress().getHostAddress()); }
        if (r[0] == R_UPLOAD) {
            if (!req[0].equals("POST")) { answer(out, "405 Method Not Allowed", null, NONE, only, "Allow: POST\r\n"); return; }
            take(s, in, out, query(req[1], "name"), h); return;
        }
        if (!only && !req[0].equals("GET")) { answer(out, "405 Method Not Allowed", null, NONE, false, "Allow: GET, HEAD\r\n"); drain(s, in, out); return; }
        switch (r[0]) {
            case R_SLASH: answer(out, "302 Found", null, NONE, only, "Location: /" + key + "/\r\n"); return;
            case R_PAGE: { List<String> labels = new ArrayList<>(); long[] sizes = new long[list.length]; for (int i = 0; i < list.length; i++) { labels.add(list[i].label); sizes[i] = Math.max(0, list[i].size()); } answer(out, "200 OK", "text/html; charset=utf-8", page(page, labels, sizes, units, upload).getBytes(StandardCharsets.UTF_8), only, FRESH + CLOSED); return; }
            case R_STATE: answer(out, "200 OK", "application/json", ("{\"up\":" + upload + ",\"n\":" + list.length + "}").getBytes(StandardCharsets.UTF_8), only, FRESH); return;
            case R_FILE: send(out, list[r[1]], h.get("range"), only, false); return;
            case R_VIEW: send(out, list[r[1]], h.get("range"), only, !shownAs(list[r[1]].name()).isEmpty()); return;
            case R_ZIP: zip(out, list, only); return;
            default: answer(out, "404 Not Found", null, NONE, only, null);
        }
    }

    /** One file, or the part of it asked for; `show`: for the browser's own player or picture view. */
    private void send(OutputStream out, Src f, String range, boolean only, boolean show) throws IOException {
        long size = f.size(); InputStream in; long[] ab = rangeOf(range, size); boolean part = ab != null;
        if (part && ab.length == 0) { answer(out, "416 Range Not Satisfiable", null, NONE, only, "Content-Range: bytes */" + size + "\r\n"); return; }
        long from = part ? ab[0] : 0, len = part ? ab[1] - ab[0] + 1 : size;
        try { if (size < 0) throw new IOException("gone"); in = f.open(from); } catch (IOException | RuntimeException e) { answer(out, "404 Not Found", null, NONE, only, null); return; }
        try (InputStream src = in) {
            head(out, part ? "206 Partial Content" : "200 OK", show ? shownType(f.name()) : "application/octet-stream", len, "Accept-Ranges: bytes\r\n" + (part ? "Content-Range: bytes " + ab[0] + "-" + ab[1] + "/" + size + "\r\n" : "") + "Content-Disposition: " + (show ? "inline" : "attachment") + "; filename*=UTF-8''" + encode(f.name()) + "\r\n");
            if (!only) pour(src, out, len, null); out.flush();
        }
    }
    /** { from, to }; none: null (the whole file); not to be had: an empty one. */
    static long[] rangeOf(String h, long size) {
        if (h == null || !h.trim().startsWith("bytes=")) return null; String x = h.trim().substring(6).split(",", 2)[0].trim(); int d = x.indexOf('-'); if (d < 0) return null;
        String a = x.substring(0, d).trim(), b = x.substring(d + 1).trim(); long[] bad = {}; if (!a.matches("[0-9]{0,18}") || !b.matches("[0-9]{0,18}") || (a.isEmpty() && b.isEmpty()) || size <= 0) return bad;
        long from = a.isEmpty() ? Math.max(0, size - Long.parseLong(b)) : Long.parseLong(a), to = a.isEmpty() || b.isEmpty() ? size - 1 : Math.min(size - 1, Long.parseLong(b)); return from > to ? bad : new long[] { from, to };
    }
    /** Exactly `len` bytes passed on; a file that got shorter meanwhile ends the connection, so the other side sees a broken download, never a short file. */
    private void pour(InputStream in, OutputStream out, long len, CRC32 crc) throws IOException {
        byte[] b = new byte[1 << 17];
        while (len > 0) { int n = in.read(b, 0, (int) Math.min(b.length, len)); if (n <= 0) throw new IOException("shorter"); if (!alive) throw new IOException("stopped"); if (crc != null) crc.update(b, 0, n); out.write(b, 0, n); len -= n; sent.addAndGet(n); last = System.nanoTime(); }
    }
    private void zip(OutputStream out, Src[] list, boolean only) throws IOException {
        List<Src> there = new ArrayList<>(); List<String> labels = new ArrayList<>(); List<Long> sizes = new ArrayList<>();
        for (Src f : list) { long n = f.size(); if (n < 0) continue; try (InputStream in = f.open(0)) { there.add(f); labels.add(f.label); sizes.add(n); } catch (IOException | RuntimeException e) { /* gone since: left out */ } }
        if (there.isEmpty()) { answer(out, "404 Not Found", null, NONE, only, null); return; }
        List<String> names = zipNames(labels); List<ZipFile> zs = new ArrayList<>(); for (int i = 0; i < names.size(); i++) zs.add(new ZipFile(names.get(i), sizes.get(i), dosTime(there.get(i).modified(), java.util.TimeZone.getDefault())));
        head(out, "200 OK", "application/zip", zipPlan(zs), "Content-Disposition: attachment; filename*=UTF-8''" + encode(zipName(labels)) + "\r\n"); if (only) { out.flush(); return; }
        long at = 0, len = 0;
        for (int i = 0; i < zs.size(); i++) { ZipFile z = zs.get(i); out.write(zipHead(z)); CRC32 crc = new CRC32(); try (InputStream in = there.get(i).open(0)) { pour(in, out, z.size, crc); } z.crc = (int) crc.getValue(); out.write(zipAfter(z)); at = z.at + zipHead(z).length + z.size + zipAfter(z).length; }
        for (ZipFile z : zs) { byte[] b = zipLine(z); len += b.length; out.write(b); }
        out.write(zipEnd(zs.size(), len, at)); out.flush();
    }

    /** A file sent back: refused unless the switch is on; written beside its place and put there when it is whole. */
    private void take(Socket s, InputStream in, OutputStream out, String raw, Map<String, String> h) throws IOException {
        File dir = into; if (!upload || dir == null) { answer(out, "403 Forbidden", null, NONE, false, null); drain(s, in, out); return; }
        long len; try { len = Long.parseLong(h.getOrDefault("content-length", "")); } catch (NumberFormatException e) { len = -1; }
        if (len < 0 || h.containsKey("transfer-encoding")) { answer(out, "411 Length Required", null, NONE, false, null); drain(s, in, out); return; }
        dir.mkdirs(); long free = dir.getUsableSpace(); if (!dir.isDirectory() || (free > 0 && free - KEEP_FREE < len)) { answer(out, "507 Insufficient Storage", null, NONE, false, null); drain(s, in, out); return; }
        if ("100-continue".equalsIgnoreCase(h.get("expect"))) { out.write("HTTP/1.1 100 Continue\r\n\r\n".getBytes(StandardCharsets.US_ASCII)); out.flush(); }
        String name = keptName(raw); File part = reserve(dir, name, KtNameSafe.TEMP_SUFFIX); boolean done = false;
        try {
            try (OutputStream f = new BufferedOutputStream(new FileOutputStream(part), 1 << 17)) {
                byte[] b = new byte[1 << 17]; for (long left = len; left > 0; ) { int n = in.read(b, 0, (int) Math.min(b.length, left)); if (n < 0) throw new IOException("cut off"); if (!alive) throw new IOException("stopped"); f.write(b, 0, n); left -= n; received.addAndGet(n); last = System.nanoTime(); }
            }
            File to = reserve(dir, name, ""); if (!part.renameTo(to)) { to.delete(); throw new IOException("rename"); }
            done = true; got.incrementAndGet(); Kept k = kept; if (k != null) try { k.kept(to); } catch (RuntimeException ignored) {}
            answer(out, "200 OK", "application/json", "{\"ok\":true}".getBytes(StandardCharsets.UTF_8), false, null);
        } finally { if (!done) part.delete(); }
    }
    /** A name of its own in the folder, made at once (an empty file), so that nothing there is ever written over. */
    static File reserve(File dir, String name, String end) throws IOException {
        for (int n = 1; n < 10000; n++) { File f = new File(dir, (n == 1 ? name : numbered(name, n)) + end); if (f.createNewFile()) return f; }
        throw new IOException("names");
    }
}
