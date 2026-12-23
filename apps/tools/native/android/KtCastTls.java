package app.kurokawa.tools;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * TLS to a Chromecast for the shared casting engine (kt-core's cast/, std-only Rust without a TLS of its own): a
 * loopback door. The engine connects, says «key address port», and once the television's handshake is done gets «+»
 * and then the clear bytes both ways. The key is known to the engine alone, and only an address of a home network is
 * ever connected to.
 *
 * A Chromecast shows a certificate it signed itself and changes every day or two: there is no authority to ask, so
 * it is taken as it is — for these connections only. Plain Java (no Android class): core/kt-android/jvmtest tests it.
 */
public final class KtCastTls {
    private KtCastTls() {}
    private static ServerSocket door; private static String key = "";

    /** The door's port, opened the first time. */
    public static synchronized int open() throws Exception {
        if (door != null && !door.isClosed()) return door.getLocalPort();
        byte[] b = new byte[16]; new SecureRandom().nextBytes(b); StringBuilder k = new StringBuilder(); for (byte x : b) k.append(String.format(java.util.Locale.ROOT, "%02x", x)); key = k.toString();
        final ServerSocket s = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1")); door = s;
        thread(() -> { while (!s.isClosed()) { Socket c; try { c = s.accept(); } catch (Exception e) { break; } thread(() -> serve(c), "kt-cast-tls"); } }, "kt-cast-door");
        return s.getLocalPort();
    }
    public static synchronized String key() { return key; }
    public static synchronized void close() { try { if (door != null) door.close(); } catch (Exception ignored) {} door = null; key = ""; }

    private static void thread(Runnable r, String n) { Thread t = new Thread(r, n); t.setDaemon(true); t.start(); }
    private static void shut(Socket s) { try { if (s != null) s.close(); } catch (Exception ignored) {} }

    static boolean home(InetAddress a) { return a instanceof java.net.Inet4Address && (a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isLoopbackAddress() || ((a.getAddress()[0] & 255) == 100 && (a.getAddress()[1] & 0xc0) == 64)); }

    private static void serve(Socket in) {
        Socket raw = null; SSLSocket tls = null;
        try {
            in.setTcpNoDelay(true); in.setSoTimeout(5000);
            StringBuilder l = new StringBuilder(); InputStream is = in.getInputStream(); int c;
            while ((c = is.read()) > 0 && c != '\n') { l.append((char) c); if (l.length() > 120) throw new java.io.IOException("too long"); }
            String[] p = l.toString().trim().split(" "); String k = key();
            if (p.length != 3 || k.isEmpty() || !MessageDigest.isEqual(p[0].getBytes(StandardCharsets.US_ASCII), k.getBytes(StandardCharsets.US_ASCII)) || !p[1].matches("\\d{1,3}(\\.\\d{1,3}){3}")) throw new java.io.IOException("refused");
            InetAddress to = InetAddress.getByName(p[1]); if (!home(to)) throw new java.io.IOException("refused");
            raw = new Socket(); raw.setTcpNoDelay(true); raw.connect(new InetSocketAddress(to, Integer.parseInt(p[2])), 5000); raw.setSoTimeout(8000);
            SSLContext x = SSLContext.getInstance("TLS");
            x.init(null, new TrustManager[] { new X509TrustManager() {
                public void checkClientTrusted(X509Certificate[] a, String b) throws java.security.cert.CertificateException { throw new java.security.cert.CertificateException("no clients"); }
                public void checkServerTrusted(X509Certificate[] a, String b) { /* its own certificate: see above */ }
                public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            } }, new SecureRandom());
            tls = (SSLSocket) x.getSocketFactory().createSocket(raw, p[1], Integer.parseInt(p[2]), true);
            tls.startHandshake(); raw.setSoTimeout(0); in.setSoTimeout(0);
            in.getOutputStream().write('+'); in.getOutputStream().flush();
            final SSLSocket t = tls; thread(() -> pump(in, t), "kt-cast-up"); pump(t, in);
        } catch (Exception e) { shut(in); shut(tls); shut(raw); }
    }
    private static void pump(Socket from, Socket to) {
        byte[] b = new byte[16384]; int n;
        try { InputStream i = from.getInputStream(); OutputStream o = to.getOutputStream(); while ((n = i.read(b)) > 0) { o.write(b, 0, n); o.flush(); } } catch (Exception ignored) {} finally { shut(from); shut(to); }
    }
}
