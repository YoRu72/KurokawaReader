/** Whether a site has let its reader through (KtMangaPass): the window goes by itself only when that is sure. */
public class MangaPassT {
    static int fails = 0;
    static void ok(String n, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + n); if (!c) fails++; }
    static final String U = "https://www.site.example/list?a=[b]";
    static final String[] P = { "cf_clearance", "techaro.lol-anubis-auth" };
    static KtMangaPass of(boolean waits, boolean sure, String had) { return new KtMangaPass(U, waits, sure, P, had); }
    static final int NO = KtMangaPass.NO, YES = KtMangaPass.YES, ASK = KtMangaPass.ASK;
    public static void main(String[] a) {
        ok("whose page it is", KtMangaPass.hostOf(U).equals("site.example") && KtMangaPass.hostOf("https://Site.Example:8443/a b").equals("site.example") && KtMangaPass.hostOf("about:blank").isEmpty());
        KtMangaPass p = of(true, true, null);
        ok("the pass among the cookies", p.pass("a=1; cf_clearance=x=y; b=2").equals("cf_clearance=x=y;") && p.pass("Techaro.lol-anubis-auth-for-x=1").length() > 0 && p.pass("not_cf_clearance=1; cf_clearance=; techaro.lol-anubis-cookie-verification=1").isEmpty() && p.pass(null).isEmpty());

        p.begins(U); p.refused(403); ok("the check itself is not the site", p.loaded(null) == NO && p.passed(null) == NO);
        p.begins("https://site.example/list"); ok("the site's page after it is", p.loaded(null) == YES && p.passed(null) == YES);
        p = of(true, true, null); p.begins(U); p.refused(404); ok("a page that is not there is the site's answer", p.loaded(null) == YES);
        p = of(true, true, null); p.begins(U); p.refused(503); p.loaded(null); p.begins("https://elsewhere.example/ad"); ok("another site's page is not this one's", p.loaded(null) == NO && p.passed(null) == NO);
        p.begins(U); p.failed(); ok("nor one that did not come", p.loaded(null) == NO && p.passed(null) == NO);

        // (A phone's browser says «refused» first and «begins» after it.)
        p = of(true, true, null); p.refused(403); p.begins(U); ok("told of before the page begins: the check stays open", p.loaded(null) == NO && p.passed(null) == NO);
        p.refused(403); p.begins(U); ok("the same check once more stays too", p.loaded(null) == NO);
        p.begins("https://site.example/list"); ok("and the site's page after it ends it", p.loaded(null) == YES && p.passed(null) == YES);
        p = of(true, true, null); p.failed(); p.begins(U); ok("one that did not come, told of first", p.loaded(null) == NO && p.passed(null) == NO);
        p = of(true, false, null); p.begins(U); p.loaded(null); p.refused(429); p.begins(U); ok("nor is the site asked while a refusal told of first stands there", p.loaded(null) == NO && p.passed(null) == NO);

        p = of(true, false, "cf_clearance=old"); p.begins(U);
        ok("a check that looks like a page proves nothing", p.loaded("cf_clearance=old") == NO);
        ok("closed there, the site is asked", p.passed("cf_clearance=old") == ASK);
        ok("a new pass does", p.loaded("cf_clearance=new") == YES && p.passed("cf_clearance=new") == YES);
        p = of(true, false, null); p.begins(U); p.loaded(null); int asked = 0; for (int i = 0; i < 6; i++) { p.begins(U); if (p.loaded(null) == ASK) asked++; } ok("after a further page the site is asked, three times at most", asked == 3);
        p = of(true, false, null); p.begins(U); p.refused(429); ok("never while a refusal stands there", p.loaded(null) == NO && p.passed(null) == NO);

        p = of(false, true, null); p.begins(U); ok("opened by the reader: it stays until they close it", p.loaded("cf_clearance=new") == NO && p.passed(null) == YES);
        ok("closed before anything came", of(true, true, null).passed(null) == NO && of(true, false, null).passed(null) == NO);
        System.out.println(fails == 0 ? "ALL OK" : fails + " FAILED"); if (fails > 0) System.exit(1);
    }
}
