import java.util.*;
/** KtFontWalk: nested folders, names whatever the provider's mime, upper-case extensions, a listing that throws, an
 *  empty folder, kinds skipped and counted. */
public class FontWalkT {
  static int bad = 0; static void ok(String n, boolean c, Object x) { System.out.println((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + x)); if (!c) bad++; }
  static KtFontWalk.Node f(String n) { return new KtFontWalk.Node() { public String name() { return n; } public boolean isDir() { return false; } public Iterable<KtFontWalk.Node> children() { return null; } }; }
  static KtFontWalk.Node d(String n, KtFontWalk.Node... k) { return new KtFontWalk.Node() { public String name() { return n; } public boolean isDir() { return true; } public Iterable<KtFontWalk.Node> children() { return Arrays.asList(k); } }; }
  static KtFontWalk.Node broken(String n) { return new KtFontWalk.Node() { public String name() { return n; } public boolean isDir() { return true; } public Iterable<KtFontWalk.Node> children() throws Exception { throw new SecurityException("Permission Denial"); } }; }
  public static void main(String[] a) {
    KtFontWalk.Result r = KtFontWalk.walk(d("root", f("a.ttf"), d("Signs", f("b.otf"), d("Deep", f("c.ttc"))), f("readme.txt")), null);
    ok("nested: fonts of every depth", r.fonts.size() == 3, r.names);
    ok("nested: flat names keep the folders", r.names.contains("Signs_Deep_c.ttc") && r.names.contains("Signs_b.otf"), r.names);
    r = KtFontWalk.walk(d("root", f("SHOUT.TTF"), f("Mixed.OtF"), f("Coll.TTC")), null);
    ok("upper-case extensions read", r.fonts.size() == 3, r.names);
    r = KtFontWalk.walk(d("root", f("noext"), f("web.woff2"), f("web.WOFF"), f("t1.pfb"), f("pack.zip")), null);
    ok("kinds skipped counted, archives counted, others ignored", r.fonts.isEmpty() && r.skipped.get("woff2") == 1 && r.skipped.get("woff") == 1 && r.skipped.get("pfb") == 1 && r.archives == 1 && r.seen == 5, r.skipped + " seen " + r.seen);
    r = KtFontWalk.walk(d("root", broken("Locked"), f("x.ttf")), null);
    ok("a listing that throws: counted, its error kept, the rest read", r.unreadable == 1 && r.lastError.startsWith("SecurityException") && r.fonts.size() == 1, r.lastError);
    r = KtFontWalk.walk(broken("root"), null);
    ok("the root unreadable: said", r.unreadable == 1 && r.fonts.isEmpty(), r.unreadable);
    r = KtFontWalk.walk(d("root"), null);
    ok("empty: nothing, nothing skipped", r.fonts.isEmpty() && r.skipped.isEmpty() && r.seen == 0, r.seen);
    ok("hidden files ignored", KtFontWalk.walk(d("root", f(".x.ttf")), null).fonts.isEmpty(), "");
    System.out.println(bad == 0 ? "all passed" : bad + " failed"); System.exit(bad == 0 ? 0 : 1);
  }
}
