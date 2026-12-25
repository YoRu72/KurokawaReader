package app.kurokawa.tools;

import android.Phone;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.List;

/** KtReadBars on the phone of readbarsstubs.txt, Android 8 to 15: when it says that the system brought its bars back. */
public final class ReadBarsT {
    static int bad; static void ok(String what, boolean c, Object got) { if (!c) { bad++; System.out.println("FAIL " + what + "  " + got); } }
    static List<String> said; static Object back;
    static KtReadBars open() { said = new ArrayList<>(); back = null; return new KtReadBars(new android.app.Activity(), Phone.web, (JSObject x) -> { back = x.all.get("back"); said.add(String.valueOf(back)); }); }

    public static void main(String[] a) {
        for (int sdk : new int[] { 26, 27, 28, 29, 30, 34, 35 }) {
            String on = "Android API " + sdk + ": "; Phone.fresh(sdk); KtReadBars k = open(); k.hold(true, false); Phone.pass(2000); ok(on + "shown", said.equals(List.of("false")), said);
            for (int i = 0; i < 3; i++) { k.hold(false, false); Phone.pass(2000); ok(on + "hidden, they are gone", Phone.stands == 6 && Boolean.FALSE.equals(k.sizes().all.get("back")), k.sizes()); k.hold(true, false); Phone.pass(2000); }
            ok(on + "three times hidden and shown, the page is told nothing new", said.equals(List.of("false")), said);
            k.hold(false, false); Phone.pass(2000); Phone.system(0); Phone.pass(50); ok(on + "both brought back by the system", Boolean.TRUE.equals(back), said);
            int n = Phone.hides; k.hold(false, false); Phone.pass(2000); ok(on + "asked again, they go", Phone.hides == n + 1 && Phone.stands == 6 && Boolean.FALSE.equals(back), said);
            Phone.system(4); Phone.pass(50); ok(on + "the buttons alone brought back", Boolean.TRUE.equals(back), said); Phone.system(6); Phone.pass(50); ok(on + "… and taken away", Boolean.FALSE.equals(back), said);
            k.end(); Phone.pass(2000); ok(on + "closed: shown, nothing kept", Phone.stands == 0 && back == null, said);
            // (Opened with the bars away from the start, and on a phone that never lets them go.)
            Phone.fresh(sdk); k = open(); k.hold(false, false); Phone.pass(2000); ok(on + "away from the start", said.equals(List.of("false")), said);
            Phone.fresh(sdk); Phone.deaf = true; k = open(); k.hold(false, false); Phone.pass(2000); ok(on + "never let go", Boolean.TRUE.equals(back), said);
        }
        System.out.println(bad == 0 ? "readbars: the phone's half, all passed" : bad + " FAILED"); System.exit(bad == 0 ? 0 : 1);
    }
}
