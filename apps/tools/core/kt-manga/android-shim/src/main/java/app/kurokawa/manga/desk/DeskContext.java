package app.kurokawa.manga.desk;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import java.util.HashMap;
import java.util.Map;

/** What a phone's Context is to an extension, on a computer: a place for its settings and its temporary files. */
public final class DeskContext extends Context {
    private final File files, cache, prefs;
    private final String name;
    private final Cover cover;
    private final Map<String, DeskPreferences> open = new HashMap<>();

    public DeskContext(File files, File cache, String packageName) { this(files, cache, packageName, Cover.NONE); }

    public DeskContext(File files, File cache, String packageName, Cover cover) {
        this.files = files; this.cache = cache; this.name = packageName; this.cover = cover;
        this.prefs = new File(files, "prefs");
        files.mkdirs(); cache.mkdirs(); prefs.mkdirs();
    }

    @Override public Context getApplicationContext() { return this; }
    @Override public File getFilesDir() { return files; }
    @Override public File getCacheDir() { return cache; }
    @Override public String getPackageName() { return name; }

    @Override public synchronized SharedPreferences getSharedPreferences(String name, int mode) {
        return open.computeIfAbsent(name, n -> new DeskPreferences(fileOf(n), cover));
    }

    @Override public synchronized boolean deleteSharedPreferences(String name) {
        DeskPreferences p = open.remove(name);
        if (p != null) p.edit().clear().commit();
        File f = fileOf(name);
        return !f.exists() || f.delete();
    }

    /** An extension names its own settings: the name never leaves the folder. */
    private File fileOf(String name) {
        String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
        return new File(prefs, safe.equals(name) && safe.length() < 100 ? safe + ".txt" : safe.substring(0, Math.min(60, safe.length())) + "-" + Integer.toHexString(name.hashCode()) + ".txt");
    }
}
