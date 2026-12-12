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
    // (FONTNET-E) The keep rule, from the table the page's and the PC shell's copies also run (KT_FONTKEEP_CASES).
    String cases = System.getenv("KT_FONTKEEP_CASES");
    if (cases != null) {
      int n = 0;
      try { for (String line : java.nio.file.Files.readAllLines(java.nio.file.Paths.get(cases), java.nio.charset.StandardCharsets.UTF_8)) {
        if (line.isEmpty() || line.startsWith("#")) continue; String[] p = line.split("\\|", -1);
        if (p[0].equals("safe")) { String in = String.join("|", Arrays.copyOfRange(p, 1, p.length - 1)); ok("keep: safe «" + in + "»", KtFontWalk.safeName(in).equals(p[p.length - 1]), KtFontWalk.safeName(in)); n++; continue; }
        String[] f = p[1].split(":"); List<String[]> have = new ArrayList<>();
        if (!p[2].isEmpty()) for (String h : p[2].split(";")) { String[] x = h.split(":"); have.add(new String[] { x[0], x[1], x[2].equals("-") ? null : x[2] }); }
        String got = KtFontWalk.planKeep(f[0], Long.parseLong(f[1]), f[2], have);
        ok("keep: " + p[1] + " | " + p[2], got.equals(p[3]), got); n++;
      } } catch (java.io.IOException e) { ok("keep: cases read", false, e); }
      ok("keep: cases run (" + n + ")", n >= 10, n);
    }
    // (A1) family names read on the phone: ID 1 first, then 16, 4, 6; duplicates once; Mac Roman too; WOFF and junk none
    { byte[] f = sfnt(new Object[][] { { 3, 1, 16, "Typo Fam" }, { 3, 1, 4, "My Fam Bold" }, { 3, 1, 1, "My Fam" }, { 1, 0, 1, "My Fam" }, { 3, 1, 6, "MyFam-Bold" }, { 3, 1, 2, "Bold" } });
      List<String> n = KtFontWalk.families(f);
      ok("families: ID 1 first, then 16, 4, 6, once each", n.equals(Arrays.asList("My Fam", "Typo Fam", "My Fam Bold", "MyFam-Bold")), n);
      ok("families: a broken file gives none", KtFontWalk.families(new byte[] { 0, 1, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 1 }).isEmpty(), "");
      try { java.io.File w = java.io.File.createTempFile("ktfont", ".woff2"); java.nio.file.Files.write(w.toPath(), f); ok("families: a WOFF2 file is not read", KtFontWalk.families(w).isEmpty(), ""); w.delete(); } catch (java.io.IOException e) { ok("families: temp file", false, e); } }
    System.out.println(bad == 0 ? "all passed" : bad + " failed"); System.exit(bad == 0 ? 0 : 1);
  }
  /** A made-up sfnt with one «name» table: rows of {platform, encoding, name ID, text}. */
  static byte[] sfnt(Object[][] rows) {
    java.io.ByteArrayOutputStream str = new java.io.ByteArrayOutputStream(); int[] off = new int[rows.length], len = new int[rows.length];
    for (int i = 0; i < rows.length; i++) { byte[] x = ((Integer) rows[i][0] == 1 ? ((String) rows[i][3]).getBytes(java.nio.charset.StandardCharsets.ISO_8859_1) : ((String) rows[i][3]).getBytes(java.nio.charset.StandardCharsets.UTF_16BE)); off[i] = str.size(); len[i] = x.length; str.write(x, 0, x.length); }
    int tab = 12 + 16; int head = 6 + rows.length * 12; java.nio.ByteBuffer b = java.nio.ByteBuffer.allocate(tab + head + str.size());
    b.putInt(0x00010000).putShort((short) 1).putShort((short) 0).putShort((short) 0).putShort((short) 0);
    b.put("name".getBytes()).putInt(0).putInt(tab).putInt(head + str.size());
    b.putShort((short) 0).putShort((short) rows.length).putShort((short) head);
    for (int i = 0; i < rows.length; i++) b.putShort((short) (int) (Integer) rows[i][0]).putShort((short) (int) (Integer) rows[i][1]).putShort((short) 0).putShort((short) (int) (Integer) rows[i][2]).putShort((short) len[i]).putShort((short) off[i]);
    b.put(str.toByteArray()); return b.array();
  }
}
