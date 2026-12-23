package app.kurokawa.tools;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioManager;
import android.provider.Settings;
import android.view.WindowManager;

/** Tools 0.26.7 — the phone player's volume and brightness are the DEVICE's: the media stream's volume (its steps, read
 *  and set through AudioManager, and every change told back — the hardware keys too) and the window's brightness
 *  (starting from the system's level, which is only read; the system's setting and its automatic mode are never
 *  changed, no permission asked; «follow the system» again when the player is left). */
final class KtLevels {
    private KtLevels() {}
    static AudioManager audio(Context c) { return (AudioManager) c.getSystemService(Context.AUDIO_SERVICE); }
    /** The media stream: its step now and its last step. */
    static int[] volume(Context c) { AudioManager a = audio(c); return new int[] { a.getStreamVolume(AudioManager.STREAM_MUSIC), a.getStreamMaxVolume(AudioManager.STREAM_MUSIC) }; }
    /** The media stream set to a step (held within 0…max), no system panel shown. */
    static int setVolume(Context c, int step) { AudioManager a = audio(c); int max = a.getStreamMaxVolume(AudioManager.STREAM_MUSIC); int s = Math.max(0, Math.min(max, step)); a.setStreamVolume(AudioManager.STREAM_MUSIC, s, 0); return s; }
    /** The system's brightness as 0…1 — what the screen shows while no window sets its own: with the automatic mode on the
     *  system writes the level it chose there as the light changes. Read when a swipe begins; -1 when it cannot be read.
     *  (The scale's top is 255 but on some makers' phones, whose own number the system tells.) */
    static float systemBrightness(Context c) {
        try {
            int top = 255; try { int id = android.content.res.Resources.getSystem().getIdentifier("config_screenBrightnessSettingMaximum", "integer", "android"); if (id != 0) top = Math.max(1, android.content.res.Resources.getSystem().getInteger(id)); } catch (Throwable ignored) {}
            int v = Settings.System.getInt(c.getContentResolver(), Settings.System.SCREEN_BRIGHTNESS); if (v > top) top = v <= 1023 ? 1023 : v <= 2047 ? 2047 : 4095;
            return Math.max(0f, Math.min(1f, v / (float) top));
        } catch (Throwable e) { return -1f; }
    }
    /** The system's automatic (light sensor's) brightness is on. */
    static boolean autoBrightness(Context c) { try { return Settings.System.getInt(c.getContentResolver(), Settings.System.SCREEN_BRIGHTNESS_MODE) == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC; } catch (Throwable e) { return false; } }
    /** The window's own brightness (-1: it follows the system). */
    static float windowBrightness(Activity a) { try { return a.getWindow().getAttributes().screenBrightness; } catch (Throwable e) { return -1f; } }
    /** The window's brightness set (0…1), or given back to the system (a negative value). On the UI thread. */
    static void setWindowBrightness(Activity a, float v) {
        a.runOnUiThread(() -> { try { WindowManager.LayoutParams lp = a.getWindow().getAttributes(); lp.screenBrightness = v < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : Math.max(0.01f, Math.min(1f, v)); a.getWindow().setAttributes(lp); } catch (Throwable ignored) {} });
    }
    /** Told of every change of the media volume (the keys, the system panel, another app). */
    interface OnVolume { void changed(int step, int max); }
    static BroadcastReceiver watch(Context c, OnVolume cb) {
        BroadcastReceiver r = new BroadcastReceiver() { @Override public void onReceive(Context ctx, Intent i) {
            if (i.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1) != AudioManager.STREAM_MUSIC) return; int[] v = volume(ctx); cb.changed(v[0], v[1]); } };
        try { c.registerReceiver(r, new IntentFilter("android.media.VOLUME_CHANGED_ACTION")); } catch (Throwable ignored) {}
        return r;
    }
    static void unwatch(Context c, BroadcastReceiver r) { try { if (r != null) c.unregisterReceiver(r); } catch (Throwable ignored) {} }
}
