package app.kurokawa.tools;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.PowerManager;

import com.getcapacitor.JSObject;

/**
 * What the phone bears just now: how warm it is and whether its battery saver is on. The page is told when either changes
 * (event «strain»), and asks the extensions fewer things at once by it (src/manga/asks.ts, pace.ts «bears»). Listened to
 * from when the page asks first until there is no page any more.
 */
final class KtStrain {
    private static BroadcastReceiver saver; private static Object warmth; private static String said = "";

    /** heat: 0 as usual · 1 a little warm · 2 the system slows down what it can do without · 3 it is hot. */
    static JSObject now(Context c) {
        JSObject o = new JSObject(); int heat = 0; boolean saving = false;
        try {
            PowerManager p = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            if (p != null) { saving = p.isPowerSaveMode(); if (Build.VERSION.SDK_INT >= 29) heat = Math.max(0, Math.min(3, p.getCurrentThermalStatus())); }
        } catch (RuntimeException ignored) { /* a phone that does not say */ }
        o.put("heat", heat); o.put("saving", saving); return o;
    }

    static synchronized void watch(Context any) {
        final Context c = any.getApplicationContext(); said = now(c).toString();
        if (saver == null) try {
            BroadcastReceiver r = new BroadcastReceiver() { @Override public void onReceive(Context x, Intent i) { tell(c); } };
            IntentFilter f = new IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED);
            if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED); else c.registerReceiver(r, f); saver = r;
        } catch (RuntimeException ignored) { /* it is asked for at the next start */ }
        if (warmth == null && Build.VERSION.SDK_INT >= 29) try {
            PowerManager p = (PowerManager) c.getSystemService(Context.POWER_SERVICE); PowerManager.OnThermalStatusChangedListener l = s -> tell(c);
            if (p != null) { p.addThermalStatusListener(l); warmth = l; }
        } catch (RuntimeException ignored) { /* the same */ }
    }

    private static synchronized void leave(Context any) {
        final Context c = any.getApplicationContext();
        if (saver != null) { try { c.unregisterReceiver(saver); } catch (RuntimeException ignored) { /* not there */ } saver = null; }
        if (warmth != null && Build.VERSION.SDK_INT >= 29) { try { ((PowerManager) c.getSystemService(Context.POWER_SERVICE)).removeThermalStatusListener((PowerManager.OnThermalStatusChangedListener) warmth); } catch (RuntimeException ignored) { /* not there */ } warmth = null; }
    }

    private static synchronized void tell(Context c) { JSObject o = now(c); String s = o.toString(); if (s.equals(said)) return; said = s; if (!KtPlugin.strainNow(o)) leave(c); }
}
