// KtLanRules (the phone's LAN finder lines) on the same lines the computer's remotelogic.rs tests read and write.
import java.nio.charset.StandardCharsets;
public class LanT {
  static int fails = 0;
  static void ok(String n, boolean c) { if (!c) { fails++; System.out.println("FAIL " + n); } }
  static KtLanRules.Peer p(String s) { byte[] b = s.getBytes(StandardCharsets.UTF_8); return KtLanRules.parse(b, b.length); }
  public static void main(String[] a) {
    KtLanRules.Peer x = p("KTLAN1 port=47914&id=0a1b2c3d4e5f6a7b&name=Desk%20%26%20Den%20PC%3D1%20%E2%9C%93&plat=windows&ver=0.27.5");
    ok("the computer's answer read", x != null && x.port == 47914 && x.id.equals("0a1b2c3d4e5f6a7b") && x.name.equals("Desk & Den PC=1 ✓") && x.plat.equals("windows") && x.ver.equals("0.27.5"));
    ok("no port", p("KTLAN1 port=0&id=ab") == null); ok("no id", p("KTLAN1 port=80") == null); ok("an id of no hex", p("KTLAN1 port=80&id=zz") == null);
    ok("not an answer", p("HTTP/1.1 200 OK") == null); ok("a port too big", p("KTLAN1 port=99999&id=ab") == null);
    ok("a broken escape", p("KTLAN1 port=80&id=ab&name=%") == null && p("KTLAN1 port=80&id=ab&name=%4") == null && p("KTLAN1 port=80&id=ab&name=%ff") == null);
    byte[] big = new byte[4000]; java.util.Arrays.fill(big, (byte) 'K'); ok("too long", KtLanRules.parse(big, big.length) == null);
    KtLanRules.Peer y = p("KTLAN1 port=5&id=AB<script>&name=a%0Ab&plat=win<32>&ver=1.0;rm&junk");
    ok("values cut as the Rust cuts them", y != null && y.id.equals("ABc") && y.name.equals("ab") && y.plat.equals("win32") && y.ver.equals("1.0rm"));
    ok("the probe", new String(KtLanRules.PROBE, StandardCharsets.US_ASCII).equals("KTLAN1?") && KtLanRules.DISCOVER_PORT == 47913);
    ok("subnet broadcast", "192.168.1.255".equals(KtLanRules.subnetBroadcast("192.168.1.37")) && KtLanRules.subnetBroadcast(null) == null && KtLanRules.subnetBroadcast("300.1.1.1") == null && KtLanRules.subnetBroadcast("fe80::1") == null);
    System.out.println(fails == 0 ? "lan: ok" : "lan: " + fails + " failed"); System.exit(fails == 0 ? 0 : 1);
  }
}
