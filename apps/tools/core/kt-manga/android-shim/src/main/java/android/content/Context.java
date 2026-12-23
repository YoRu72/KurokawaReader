package android.content;

import android.content.pm.ApplicationInfo;
import android.content.res.Resources;
import java.io.File;

public abstract class Context {
    public static final int MODE_PRIVATE = 0;

    public abstract Context getApplicationContext();
    public abstract SharedPreferences getSharedPreferences(String name, int mode);
    public abstract boolean deleteSharedPreferences(String name);
    public abstract File getFilesDir();
    public abstract File getCacheDir();
    public abstract String getPackageName();
    public ClassLoader getClassLoader() { return getClass().getClassLoader(); }
    public File getCodeCacheDir() { return getCacheDir(); }
    public File getExternalCacheDir() { return getCacheDir(); }
    public File getExternalFilesDir(String type) { return getFilesDir(); }
    public Resources getResources() { return Resources.getSystem(); }
    public ApplicationInfo getApplicationInfo() { ApplicationInfo i = new ApplicationInfo(); i.packageName = getPackageName(); i.dataDir = getFilesDir().getPath(); return i; }
    /** None of a phone's services is here. */
    public Object getSystemService(String name) { return null; }
    public final <T> T getSystemService(Class<T> type) { return null; }
}
