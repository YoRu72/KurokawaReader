import com.sun.net.httpserver.*; import java.io.*; import java.net.*; import java.nio.file.*; import java.util.*; import java.util.concurrent.*; import java.util.concurrent.atomic.*;
/** GatherT: the file downloader over a connection that behaves as Android's does — at most 8 KB a read (okio's segment),
 *  whatever is asked —: what comes is gathered before it is written (counted: the writes of the file), nothing of it is
 *  lost when the connection breaks, and a speed limit is the limit, not half of it. */
public class GatherT {
  static int fails = 0; static void ok(String w, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + w); if (!c) fails++; }
  /** At most 8 KB a read; after `breakAt` bytes the connection is reset. */
  static final class Small extends FilterInputStream {
    long left; Small(InputStream in, long breakAt) { super(in); left = breakAt; }
    @Override public int read(byte[] b, int o, int n) throws IOException { if (left <= 0) throw new SocketException("Connection reset"); int r = in.read(b, o, (int) Math.min(Math.min(n, 8192), left)); if (r > 0) left -= r; return r; }
  }
  static final class Phone extends HttpURLConnection {
    final HttpURLConnection c; final long breakAt; Phone(HttpURLConnection c, long breakAt) { super(c.getURL()); this.c = c; this.breakAt = breakAt; }
    @Override public void disconnect() { c.disconnect(); } @Override public boolean usingProxy() { return false; } @Override public void connect() throws IOException { c.connect(); }
    @Override public int getResponseCode() throws IOException { return c.getResponseCode(); } @Override public String getHeaderField(String n) { return c.getHeaderField(n); } @Override public Map<String, List<String>> getHeaderFields() { return c.getHeaderFields(); }
    @Override public InputStream getInputStream() throws IOException { return new Small(c.getInputStream(), breakAt); } @Override public void setRequestProperty(String k, String v) { c.setRequestProperty(k, v); }
  }
  /** Brings `n` bytes, then nothing, until it is disconnected (what a dead connection's read does on Android). */
  static final class Silent extends HttpURLConnection {
    final HttpURLConnection c; final long n; final CountDownLatch closed = new CountDownLatch(1); Silent(HttpURLConnection c, long n) { super(c.getURL()); this.c = c; this.n = n; }
    @Override public void disconnect() { closed.countDown(); } @Override public boolean usingProxy() { return false; } @Override public void connect() throws IOException { c.connect(); }
    @Override public int getResponseCode() throws IOException { return c.getResponseCode(); } @Override public String getHeaderField(String k) { return c.getHeaderField(k); } @Override public Map<String, List<String>> getHeaderFields() { return c.getHeaderFields(); } @Override public void setRequestProperty(String k, String v) { c.setRequestProperty(k, v); }
    @Override public InputStream getInputStream() throws IOException { return new FilterInputStream(c.getInputStream()) { long left = n;
      @Override public int read(byte[] b, int o, int l) throws IOException { if (left <= 0) { try { closed.await(60, TimeUnit.SECONDS); } catch (InterruptedException e) { /* closed */ } throw closed.getCount() == 0 ? new SocketException("Socket closed") : new SocketTimeoutException("Read timed out"); } int r = in.read(b, o, (int) Math.min(l, left)); if (r > 0) left -= r; return r; } }; }
  }
  static final class Counted extends RandomAccessFile { final AtomicInteger n; Counted(File f, AtomicInteger n) throws IOException { super(f, "rw"); this.n = n; } @Override public void write(byte[] b, int o, int l) throws IOException { n.incrementAndGet(); super.write(b, o, l); } }

  public static void main(String[] a) throws Exception {
    byte[] data = new byte[8 << 20]; new Random(3).nextBytes(data);
    HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0); s.setExecutor(Executors.newCachedThreadPool(r -> { Thread t = new Thread(r); t.setDaemon(true); return t; }));
    s.createContext("/f", ex -> { String range = ex.getRequestHeaders().getFirst("Range"); ex.getResponseHeaders().add("ETag", "\"v1\""); ex.getResponseHeaders().add("Accept-Ranges", "bytes"); int f = 0, t = data.length - 1;
      if (range != null) { String[] p = range.substring(6).split("-"); f = Integer.parseInt(p[0]); if (p.length > 1 && !p[1].isEmpty()) t = Integer.parseInt(p[1]); ex.getResponseHeaders().add("Content-Range", "bytes " + f + "-" + t + "/" + data.length); }
      ex.sendResponseHeaders(range == null ? 200 : 206, t - f + 1); try (OutputStream o = ex.getResponseBody()) { o.write(data, f, t - f + 1); } catch (IOException e) { /* cut by the reader */ } });
    s.start(); URL u = new URL("http://127.0.0.1:" + s.getAddress().getPort() + "/f"); File dir = Files.createTempDirectory("gather").toFile();
    AtomicInteger writes = new AtomicInteger(); KrDownloader.testWriters = f -> new Counted(f, writes);
    { File out = new File(dir, "a.part"); KrDownloader.Opts o = new KrDownloader.Opts(); o.state = new File(dir, "a.state");
      KrDownloader.fetch(u, out, 4, x -> new Phone((HttpURLConnection) x.openConnection(Proxy.NO_PROXY), Long.MAX_VALUE), new AtomicBoolean(), new AtomicLong(), new KrDownloader.Result(), () -> {}, o);
      ok("8 MB in reads of 8 KB: whole, and written in " + writes.get() + " pieces (1024 reads)", Arrays.equals(Files.readAllBytes(out.toPath()), data) && writes.get() <= 1024 / 4); }
    { // (Every connection resets after 100 000 bytes — no whole number of 64 KB —: what it brought before is in the file.)
      File out = new File(dir, "b.part"); KrDownloader.Opts o = new KrDownloader.Opts(); o.state = new File(dir, "b.state"); AtomicLong got = new AtomicLong(); AtomicLong asked = new AtomicLong();
      KrDownloader.fetch(u, out, 2, x -> { asked.incrementAndGet(); return new Phone((HttpURLConnection) x.openConnection(Proxy.NO_PROXY), 100_000); }, new AtomicBoolean(), got, new KrDownloader.Result(), () -> {}, o);
      ok("connections that break every 100 000 bytes: whole, each going on from the byte it broke at (" + asked.get() + " requests)", Arrays.equals(Files.readAllBytes(out.toPath()), data) && got.get() == data.length && asked.get() <= data.length / 100_000 + 20); }
    KrDownloader.testWriters = null;
    { // (The third connection sends 100 000 bytes and then nothing, its socket open: Android's read waits for the time limit, a minute.)
      File out = new File(dir, "c.part"); KrDownloader.Opts o = new KrDownloader.Opts(); o.state = new File(dir, "c.state"); o.stallMs = 1500; AtomicInteger k = new AtomicInteger(); KrDownloader.Result r = new KrDownloader.Result(); AtomicLong got = new AtomicLong(); long t0 = System.nanoTime();
      KrDownloader.fetch(u, out, 4, x -> { HttpURLConnection c = (HttpURLConnection) x.openConnection(Proxy.NO_PROXY); return k.incrementAndGet() == 3 ? new Silent(c, 100_000) : c; }, new AtomicBoolean(), got, r, () -> {}, o); double sec = (System.nanoTime() - t0) / 1e9;
      ok(String.format(Locale.ROOT, "a connection gone silent is let go and its part asked again (%.1f s, not a minute), the server not taken to refuse", sec), Arrays.equals(Files.readAllBytes(out.toPath()), data) && got.get() == data.length && sec < 15 && !r.refused); }
    { // (Paused while a connection is silent: stopped at once, not at the read's end.)
      File out = new File(dir, "d.part"); KrDownloader.Opts o = new KrDownloader.Opts(); o.state = new File(dir, "d.state"); AtomicInteger k = new AtomicInteger(); AtomicBoolean stop = new AtomicBoolean(); Thread p = new Thread(() -> { try { Thread.sleep(1500); } catch (InterruptedException e) { return; } stop.set(true); }); p.start(); long t0 = System.nanoTime();
      KrDownloader.fetch(u, out, 4, x -> { HttpURLConnection c = (HttpURLConnection) x.openConnection(Proxy.NO_PROXY); return k.incrementAndGet() >= 3 ? new Silent(c, 10_000) : c; }, stop, new AtomicLong(), new KrDownloader.Result(), () -> {}, o); double sec = (System.nanoTime() - t0) / 1e9;
      ok(String.format(Locale.ROOT, "paused while connections are silent: stopped in %.1f s", sec), sec < 6 && o.state.exists()); }
    { // (512 KB a second over 1 MB in reads of 8 KB: two seconds — four when a read pays for the 16 KB it asked.)
      KrDownloader.Limiter l = new KrDownloader.Limiter(512 << 10); KrDownloader.Gather g = new KrDownloader.Gather(); InputStream in = new Small(new ByteArrayInputStream(data, 0, 1 << 20), Long.MAX_VALUE); long n = 0, t0 = System.nanoTime();
      while (n < 1 << 20) n += g.read(in, (1 << 20) - n, l, null, new AtomicBoolean()); double sec = (System.nanoTime() - t0) / 1e9;
      ok(String.format(Locale.ROOT, "a limit of 512 KB a second lets 512 KB a second through (1 MB in %.1f s)", sec), sec > 1.5 && sec < 3.2); }
    for (File f : dir.listFiles()) f.delete(); dir.delete(); s.stop(0); System.out.println(fails == 0 ? "all passed" : fails + " failed"); System.exit(fails == 0 ? 0 : 1);
  }
}
