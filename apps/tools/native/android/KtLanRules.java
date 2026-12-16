package app.kurokawa.tools;

import java.nio.charset.StandardCharsets;

/**
 * The LAN finder's lines, as the computer's remotelogic.rs reads and writes them: the probe «KTLAN1?» broadcast on UDP
 * port 47913 and the one-line answer «KTLAN1 port=…&id=…&name=…&plat=…&ver=…» (values percent-encoded). Plain Java, so
 * the host tests run it (tests/native/lan.sh) against the same lines the Rust tests use.
 */
final class KtLanRules {
    private KtLanRules() {}

    static final int DISCOVER_PORT = 47913;
    static final byte[] PROBE = "KTLAN1?".getBytes(StandardCharsets.US_ASCII);
    static final String HEAD = "KTLAN1 ";

    /** One app that answered. */
    static final class Peer { String id = "", name = "", plat = "", ver = ""; int port; }

    private static String dec(String s) {
        byte[] b = s.getBytes(StandardCharsets.UTF_8); java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        for (int i = 0; i < b.length; i++) {
            if (b[i] == '%') {
                if (i + 2 >= b.length) return null;
                int hi = Character.digit(b[i + 1], 16), lo = Character.digit(b[i + 2], 16); if (hi < 0 || lo < 0) return null;
                o.write(hi * 16 + lo); i += 2;
            } else o.write(b[i]);
        }
        java.nio.charset.CharsetDecoder d = StandardCharsets.UTF_8.newDecoder();
        try { return d.decode(java.nio.ByteBuffer.wrap(o.toByteArray())).toString(); } catch (java.nio.charset.CharacterCodingException e) { return null; }
    }

    private static String keep(String s, int max, java.util.function.IntPredicate ok) {
        StringBuilder b = new StringBuilder(); int n = 0;
        for (int i = 0; i < s.length() && n < max; ) { int c = s.codePointAt(i); i += Character.charCount(c); if (ok.test(c)) { b.appendCodePoint(c); n++; } }
        return b.toString();
    }

    private static boolean alnum(int c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }

    /** An answer read; null when it is not one or is broken (remotelogic.rs parse_answer, the same cuts). */
    static Peer parse(byte[] b, int len) {
        if (len > 2048) return null;
        String s; try { s = StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(b, 0, len)).toString(); } catch (java.nio.charset.CharacterCodingException e) { return null; }
        if (!s.startsWith(HEAD)) return null;
        Peer p = new Peer();
        for (String kv : s.substring(HEAD.length()).trim().split("&", -1)) {
            int eq = kv.indexOf('='); if (eq < 0) continue;
            String k = kv.substring(0, eq), v = dec(kv.substring(eq + 1)); if (v == null) return null;
            switch (k) {
                case "port": try { int n = Integer.parseInt(v); if (n <= 0 || n > 65535) return null; p.port = n; } catch (NumberFormatException e) { return null; } break;
                case "id": p.id = keep(v, 32, c -> Character.digit(c, 16) >= 0 && c < 128); break;
                case "name": p.name = keep(v, 48, c -> !Character.isISOControl(c)); break;
                case "plat": p.plat = keep(v, 16, KtLanRules::alnum); break;
                case "ver": p.ver = keep(v, 24, c -> alnum(c) || c == '.' || c == '-'); break;
                default: break;
            }
        }
        return p.id.isEmpty() || p.port == 0 ? null : p;
    }

    /** The subnet's broadcast address for a /24 (the phone's Wi-Fi address with its last part 255), or null. */
    static String subnetBroadcast(String ipv4) {
        if (ipv4 == null) return null; String[] q = ipv4.split("\\.");
        if (q.length != 4) return null;
        for (String x : q) { try { int n = Integer.parseInt(x); if (n < 0 || n > 255) return null; } catch (NumberFormatException e) { return null; } }
        return q[0] + "." + q[1] + "." + q[2] + ".255";
    }
}
