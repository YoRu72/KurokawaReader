// The Android downloader (native/android/KrDownloader.java) on its own, against tests/native/downloader/server.cjs:
// the time taken over one connection and over several, and the file whole, from a server that cuts its answers
// short, one that ignores ranges, one that does not say the size, and an empty file — and over a phone's network: a
// moment without one, connections that drop, one that goes silent. Run by tests/downloader.cjs.
package app.kurokawa.reader;

import java.io.File;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

public class Run {
    static int fails = 0;
    static String sha(byte[] b) throws Exception { MessageDigest md = MessageDigest.getInstance("SHA-256"); StringBuilder hex = new StringBuilder(); for (byte x : md.digest(b)) hex.append(String.format("%02x", x)); return hex.toString(); }
    static void one(String label, URL url, int n, File dir, String want, long wantSize) throws Exception {
        File out = new File(dir, "dl.part"); out.delete();
        AtomicLong got = new AtomicLong(); KrDownloader.Result r = new KrDownloader.Result();
        long t0 = System.nanoTime();
        try {
            KrDownloader.fetch(url, out, n, (u) -> { HttpURLConnection c = (HttpURLConnection) u.openConnection(); c.setInstanceFollowRedirects(true); c.setConnectTimeout(5000); c.setReadTimeout(20000); return c; }, new AtomicBoolean(false), got, r, () -> {});
        } catch (Exception e) { System.out.println("FAIL " + label + ": " + e); fails++; return; }
        double s = (System.nanoTime() - t0) / 1e9;
        byte[] b = Files.readAllBytes(out.toPath());
        boolean ok = b.length == wantSize && (want == null || sha(b).equals(want)) && got.get() == wantSize;
        if (!ok) fails++;
        System.out.printf("%s %s: %d connection(s), ranged %s, %.2f s, %.0f KB/s, %d bytes, counted %d%n", ok ? "ok  " : "FAIL", label, r.connections, r.ranged, s, got.get() / 1024.0 / s, b.length, got.get());
    }
    /** A phone's connection: 8 KB a read at most (okio's segment); after `n` bytes it resets, or brings nothing more until it is let go. */
    static final class Phone extends HttpURLConnection {
        final HttpURLConnection c; final long n; final boolean silent; final java.util.concurrent.CountDownLatch closed = new java.util.concurrent.CountDownLatch(1);
        Phone(URL u, long n, boolean silent) throws java.io.IOException { super(u); c = (HttpURLConnection) u.openConnection(); this.n = n; this.silent = silent; }
        @Override public void disconnect() { closed.countDown(); c.disconnect(); } @Override public boolean usingProxy() { return false; } @Override public void connect() throws java.io.IOException { c.connect(); }
        @Override public int getResponseCode() throws java.io.IOException { return c.getResponseCode(); } @Override public String getHeaderField(String k) { return c.getHeaderField(k); } @Override public java.util.Map<String, java.util.List<String>> getHeaderFields() { return c.getHeaderFields(); }
        @Override public void setRequestProperty(String k, String v) { c.setRequestProperty(k, v); } @Override public String getContentType() { return c.getContentType(); }
        @Override public java.io.InputStream getInputStream() throws java.io.IOException { return new java.io.FilterInputStream(c.getInputStream()) { long left = n;
            @Override public int read(byte[] b, int o, int l) throws java.io.IOException {
                if (left <= 0) { if (silent) { try { closed.await(60, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException e) { /* closed */ } if (closed.getCount() > 0) throw new java.net.SocketTimeoutException("Read timed out"); throw new java.net.SocketException("Socket closed"); } throw new java.net.SocketException("Connection reset"); }
                int r = in.read(b, o, (int) Math.min(Math.min(l, 8192), left)); if (r > 0) left -= r; return r; } }; }
    }
    static void phone(String label, URL url, File dir, String want, long size, double most, java.util.function.Predicate<KrDownloader.Result> also, KrDownloader.Opener op) throws Exception {
        File out = new File(dir, "ph.part"); out.delete(); AtomicLong got = new AtomicLong(); KrDownloader.Result r = new KrDownloader.Result(); KrDownloader.Opts o = new KrDownloader.Opts(); o.state = new File(dir, "ph.state"); o.state.delete(); o.stallMs = 1500; long t0 = System.nanoTime();
        try { KrDownloader.fetch(url, out, 4, op, new AtomicBoolean(false), got, r, () -> {}, o); } catch (Exception e) { System.out.println("FAIL " + label + ": " + e); fails++; return; }
        double s = (System.nanoTime() - t0) / 1e9; boolean ok = sha(Files.readAllBytes(out.toPath())).equals(want) && got.get() == size && s < most && also.test(r); if (!ok) fails++;
        System.out.printf("%s %s: %.1f s, %d connection(s), refused %s%n", ok ? "ok  " : "FAIL", label, s, r.connections, r.refused);
    }
    public static void main(String[] a) throws Exception {
        String base = a[0]; String want = a[1]; File dir = new File(a[2]); long size = Long.parseLong(a[3]);
        URL own = new URL("https://books.example/a"), away = new URL("https://store.example/a"), plain = new URL("http://books.example/a");
        boolean kept = KrDownloader.sendsOn(own, own, "authorization") && KrDownloader.sendsOn(own, away, "Referer") && !KrDownloader.sendsOn(own, away, "Authorization") && !KrDownloader.sendsOn(own, away, "cookie") && !KrDownloader.sendsOn(own, plain, "Cookie");
        if (!kept) fails++; System.out.println((kept ? "ok  " : "FAIL") + " a sign-in and its cookies stay with the host they were given for");
        for (int n : new int[] { 1, 4, 8 }) one("redirected, " + n + " asked", new URL(base + "/file"), n, dir, want, size);
        one("answers cut short", new URL(base + "/flaky"), 8, dir, want, size);
        one("ranges ignored", new URL(base + "/noranges"), 8, dir, want, size);
        one("size unknown", new URL(base + "/unknown"), 8, dir, want, size);
        one("empty file", new URL(base + "/empty"), 8, dir, null, 0);
        URL f = new URL(base + "/fast"); java.util.concurrent.atomic.AtomicInteger k = new java.util.concurrent.atomic.AtomicInteger();
        phone("no network for the first two requests", f, dir, want, size, 20, (r) -> true, (u) -> { if (k.incrementAndGet() <= 2) throw new java.net.UnknownHostException("Unable to resolve host"); return (HttpURLConnection) u.openConnection(); });
        long back = System.currentTimeMillis() + 2500;
        phone("no network for a while: waited for, no try used", f, dir, want, size, 20, (r) -> System.currentTimeMillis() >= back, KrDownloader.patient((u) -> { if (System.currentTimeMillis() < back) throw new java.net.UnknownHostException(u.getHost()); return (HttpURLConnection) u.openConnection(); }, () -> System.currentTimeMillis() >= back, new AtomicBoolean(false), 60_000));
        phone("a busy server that says when to come back", new URL(base + "/busy"), dir, want, size, 20, (r) -> true, (u) -> (HttpURLConnection) u.openConnection());
        phone("every connection drops after 300 KB: none is taken for a refusal", f, dir, want, size, 60, (r) -> !r.refused, (u) -> new Phone(u, 300_000, false));
        k.set(0); phone("a connection gone silent: let go, not waited for", f, dir, want, size, 20, (r) -> !r.refused, (u) -> new Phone(u, k.incrementAndGet() == 3 ? 100_000 : Long.MAX_VALUE, true));
        System.out.println(fails == 0 ? "all passed" : fails + " FAILED");
        System.exit(fails == 0 ? 0 : 1);
    }
}
