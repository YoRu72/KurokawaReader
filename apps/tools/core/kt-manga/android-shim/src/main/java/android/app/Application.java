package android.app;

import android.content.Context;
import android.content.ContextWrapper;
import android.os.Bundle;

public class Application extends ContextWrapper {
    public interface ActivityLifecycleCallbacks {
        void onActivityCreated(Activity activity, Bundle state);
        void onActivityStarted(Activity activity);
        void onActivityResumed(Activity activity);
        void onActivityPaused(Activity activity);
        void onActivityStopped(Activity activity);
        void onActivitySaveInstanceState(Activity activity, Bundle state);
        void onActivityDestroyed(Activity activity);
    }

    public Application() { super(null); }

    /** What the system does on a phone before {@link #onCreate}. */
    public final void attach(Context base) { attachBaseContext(base); }

    @Override public Context getApplicationContext() { return this; }
    public void onCreate() {}

    /** There is never one to tell about. */
    public void registerActivityLifecycleCallbacks(ActivityLifecycleCallbacks callbacks) {}
    public void unregisterActivityLifecycleCallbacks(ActivityLifecycleCallbacks callbacks) {}
}
