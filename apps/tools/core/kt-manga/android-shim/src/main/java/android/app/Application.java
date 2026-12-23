package android.app;

import android.content.Context;
import android.content.ContextWrapper;

public class Application extends ContextWrapper {
    public Application() { super(null); }

    /** What the system does on a phone before {@link #onCreate}. */
    public final void attach(Context base) { attachBaseContext(base); }

    @Override public Context getApplicationContext() { return this; }
    public void onCreate() {}
}
