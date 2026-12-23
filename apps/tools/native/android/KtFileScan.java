package app.kurokawa.tools;

import android.content.Context;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.os.Build;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * The two indexes told of what a file job did: the app's own (KtFileIndex — opened here, too, when it may run), and
 * Android's media index on Android 10 and older: there a copy, a move or a delete made by
 * path is not noticed, so the gallery kept pictures that were gone and did not show the ones that came. From Android 11
 * the storage itself keeps the index. Only paths are handed over for a look (MediaScannerConnection): no row and no
 * file is ever deleted here — a row whose file is still there would take the file with it.
 */
final class KtFileScan {
    private KtFileScan() {}
    static final int MOST = 4000;

    /** `gone`: files or folders that left their place; `came`: those that arrived (a folder's files are looked for). */
    static void told(Context ctx, List<File> gone, List<File> came) {
        List<File> both = new ArrayList<>(gone); both.addAll(came); KtFileIndex.changed(both);
        if (Build.VERSION.SDK_INT >= 30 || ctx == null) return;
        try {
            Set<String> all = new LinkedHashSet<>();
            for (File f : came) under(f, all, 0);
            for (File f : gone) { if (!f.exists()) all.add(f.getAbsolutePath()); known(ctx, f, all); }
            if (!all.isEmpty()) MediaScannerConnection.scanFile(ctx.getApplicationContext(), all.toArray(new String[0]), null, null);
        } catch (Throwable ignored) { /* (the gallery's index only) */ }
    }
    /** After a job of `op` on `paths`: what its end event says was placed, and what is no longer where it was. */
    static void after(Context ctx, String op, List<File> paths, JSONObject end) {
        if (Build.VERSION.SDK_INT >= 30 && !KtFileIndex.isOpen()) return;
        List<File> came = new ArrayList<>(); JSONObject placed = end.optJSONObject("placed");
        if (placed != null) { JSONArray k = placed.names(); if (k != null) for (int i = 0; i < k.length(); i++) came.add(new File(placed.optString(k.optString(i)))); }
        told(ctx, op.equals("copy") ? new ArrayList<>() : paths, came);
    }

    /* ---------- the app's own index: may it run, where, and when it rests ---------- */
    private static File indexFile(Context ctx) { return new File(ctx.getNoBackupFilesDir(), "files.idx"); }
    private static android.content.SharedPreferences kept(Context ctx) { return ctx.getSharedPreferences("kt", Context.MODE_PRIVATE); }
    /** Files was opened: the index's status as JSON text, or { off: «switch» | «access» | «absent» } where there is none. */
    static String indexOpen(Context ctx) throws Exception {
        if (!kept(ctx).getBoolean("fileIndex", true)) return "{\"off\":\"switch\"}";
        if (!KtFiles.allFiles(ctx)) return "{\"off\":\"access\"}";
        if (!KtCore.available()) return "{\"off\":\"absent\"}";
        rest(ctx); return KtFileIndex.open(indexFile(ctx), KtFiles.storages(ctx), tired(ctx), KtFileIndex.FRESH);
    }
    /** The switch: off closes the index and deletes its file. */
    static void indexSwitch(Context ctx, boolean on) { kept(ctx).edit().putBoolean("fileIndex", on).apply(); if (!on) KtFileIndex.forget(indexFile(ctx)); }
    /** A nearly empty battery, or battery saving on: nothing is walked (what is known still answers). */
    private static boolean tired(Context ctx) {
        try {
            android.os.BatteryManager b = (android.os.BatteryManager) ctx.getSystemService(Context.BATTERY_SERVICE); if (b != null && b.isCharging()) return false;
            int left = b == null ? 100 : b.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY); android.os.PowerManager p = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return (left > 0 && left <= 15) || (p != null && p.isPowerSaveMode());
        } catch (Throwable e) { return false; }
    }
    private static boolean resting;
    /** Its memory given back when the phone is short of it and the app is not on the screen. */
    private static synchronized void rest(Context ctx) {
        if (resting) return; resting = true;
        ctx.getApplicationContext().registerComponentCallbacks(new android.content.ComponentCallbacks2() {
            @Override public void onTrimMemory(int level) { if (level >= TRIM_MEMORY_BACKGROUND) new Thread(KtFileIndex::close, "kt-fileindex-rest").start(); }
            @Override public void onLowMemory() {}
            @Override public void onConfigurationChanged(android.content.res.Configuration c) {}
        });
    }

    private static void under(File f, Set<String> out, int depth) {
        if (out.size() >= MOST || depth > 40) return;
        if (!f.isDirectory()) { if (f.exists()) out.add(f.getAbsolutePath()); return; }
        if (KtFileJobs.link(f)) return; File[] k = f.listFiles(); if (k != null) for (File c : k) under(c, out, depth + 1);
    }
    /** The files the index still has below `f` whose files are no longer there. */
    private static void known(Context ctx, File f, Set<String> out) {
        String p = f.getAbsolutePath();
        try (Cursor c = ctx.getContentResolver().query(MediaStore.Files.getContentUri("external"), new String[] { MediaStore.MediaColumns.DATA }, "substr(" + MediaStore.MediaColumns.DATA + ",1," + (p.length() + 1) + ")=?", new String[] { p + "/" }, null)) {
            if (c != null) while (c.moveToNext() && out.size() < MOST) { String q = c.getString(0); if (q != null && !new File(q).exists()) out.add(q); }
        } catch (Throwable ignored) { /* (an index that will not answer) */ }
    }
}
