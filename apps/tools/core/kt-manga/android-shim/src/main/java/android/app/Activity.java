package android.app;

import android.content.Context;
import android.content.ContextWrapper;

/** A screen of a phone's app. None is ever made here; sources only name the type. */
public class Activity extends ContextWrapper {
    public Activity() { super(null); }

    public final Application getApplication() { Context c = getApplicationContext(); return c instanceof Application ? (Application) c : null; }
    public boolean isDestroyed() { return true; }
    public boolean isFinishing() { return true; }
    public final void runOnUiThread(Runnable r) { new android.os.Handler(android.os.Looper.getMainLooper()).post(r); }
}
