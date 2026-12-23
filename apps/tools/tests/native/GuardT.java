package app.kurokawa.tools;

/** tests/browseguard.cjs's driver for KtWebRules: rows of tests/data/navguard.tsv on stdin, what the phone makes of each on stdout. */
public class GuardT {
    public static void main(String[] a) throws Exception {
        java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(System.in, "UTF-8")); java.io.PrintStream out = new java.io.PrintStream(System.out, true, "UTF-8"); String l;
        while ((l = in.readLine()) != null) { String[] c = l.split("\t", -1); out.println(c[0].equals("site") ? KtWebRules.siteOf(c[1]) : KtWebRules.decide(c[1], c[2], c[3], c[4].equals("1"), c[5].equals("1"), c[6].equals("1"), c[7].equals("1"), c[8], c[9], c[10].equals("1"))); }
    }
}
