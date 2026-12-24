import app.kurokawa.tools.KtCastTls;
import app.kurokawa.tools.KtCore;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The phone's casting engine as a program, for tests/castengine.cjs: a JSON line in — {"m":"cast.find","a":{…}} — one
 * out, through KtCore and the Rust library as KtCast asks it, with the TLS to a Chromecast by KtCastTls (the test's own
 * door, handed over by «cast.tls», is left aside for it).
 */
public class CastRustT {
    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, "UTF-8")); PrintStream out = new PrintStream(System.out, true, "UTF-8");
        if (!KtCore.available()) throw new Error("no core: " + KtCore.status());
        Pattern p = Pattern.compile("^\\{\"m\":\"([^\"]+)\",\"a\":(.*)\\}$", Pattern.DOTALL); String l;
        while ((l = in.readLine()) != null) {
            Matcher m = p.matcher(l); if (!m.matches()) throw new Error(l); String a = m.group(2);
            if (m.group(1).equals("cast.tls")) a = "{\"port\":" + KtCastTls.open() + ",\"key\":\"" + KtCastTls.key() + "\"}";
            try { out.println(KtCore.call(m.group(1), a)); } catch (KtCore.Failure e) { out.println("{\"e\":\"" + String.valueOf(e.getMessage()).replace("\\", "\\\\").replace("\"", "\\\"") + "\"}"); }
        }
        KtCastTls.close();
    }
}
