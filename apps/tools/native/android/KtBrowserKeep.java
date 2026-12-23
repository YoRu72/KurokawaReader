package app.kurokawa.tools;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.widget.ImageView;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * What the browser's tabs and sites look like, and where each tab's pages stood, in files of the app's own: a tab's
 * small picture and a site's icon in the cache, a tab's state (the web view's own: its pages, their places) beside the
 * app's files, so a tab is there again after Android ended the app. Nothing of a private tab comes here.
 */
final class KtBrowserKeep {
    private KtBrowserKeep() {}
    private static final int STATE_MAX = 1 << 20;
    private static final java.util.concurrent.ExecutorService IO = java.util.concurrent.Executors.newSingleThreadExecutor();
    private static final android.util.LruCache<String, Bitmap> MEM = new android.util.LruCache<String, Bitmap>(12 << 20) { @Override protected int sizeOf(String k, Bitmap b) { return b.getByteCount(); } };
    /** Pictures looked for and not there: not looked for at every row. */
    private static final Set<String> NONE = ConcurrentHashMap.newKeySet();
    private static final Map<String, Bundle> STATES = new ConcurrentHashMap<>();

    static String icon(String host) { return "icon-" + host.replaceAll("[^\\p{L}\\p{N}.-]", "_"); }
    static String tab(String id) { return "tab-" + id; }
    private static File pics(Context c) { File d = new File(c.getCacheDir(), "ktbrowser"); d.mkdirs(); return d; }
    private static File states(Context c) { File d = new File(c.getFilesDir(), "ktbrowser"); d.mkdirs(); return d; }

    static void put(Context c, String key, Bitmap b) {
        MEM.put(key, b); NONE.remove(key); final File f = new File(pics(c), key);
        IO.execute(() -> { File part = new File(f.getPath() + ".part"); try (FileOutputStream o = new FileOutputStream(part)) { if (key.startsWith("icon-")) b.compress(Bitmap.CompressFormat.PNG, 100, o); else b.compress(Bitmap.CompressFormat.JPEG, 72, o); } catch (Exception e) { return; } part.renameTo(f); });
    }
    /** The picture into a view, `none` until it is read and where there is none. A view used again for another keeps only its last. */
    static void into(Context c, ImageView v, String key, Drawable none) {
        v.setTag(key); Bitmap b = MEM.get(key); if (b != null) { v.setImageBitmap(b); return; } v.setImageDrawable(none); if (NONE.contains(key)) return; final File f = new File(pics(c), key);
        IO.execute(() -> { Bitmap got = null; try { if (f.isFile()) got = BitmapFactory.decodeFile(f.getPath()); } catch (Throwable ignored) {} if (got == null) { NONE.add(key); return; } MEM.put(key, got); final Bitmap g = got; new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> { if (key.equals(v.getTag())) v.setImageBitmap(g); }); });
    }

    static void keepState(Context c, String id, Bundle s) {
        if (s == null || s.isEmpty()) return; STATES.put(id, s); final File f = new File(states(c), id); final byte[] all = bytes(s); if (all == null) return;
        IO.execute(() -> { File part = new File(f.getPath() + ".part"); try (FileOutputStream o = new FileOutputStream(part)) { o.write(all); } catch (Exception e) { return; } part.renameTo(f); });
    }
    /** A tab's state: this run's, or the one written down; null for none, or one that cannot be read. */
    static Bundle state(Context c, String id) { Bundle s = STATES.get(id); if (s != null) return new Bundle(s); File f = new File(states(c), id); if (!f.isFile() || f.length() > STATE_MAX + 4096) return null; try { byte[] b = new byte[(int) f.length()]; try (DataInputStream in = new DataInputStream(new FileInputStream(f))) { in.readFully(b); } return bundle(b); } catch (Exception e) { return null; } }
    /** (The web view's state is made of byte arrays: those are written, with their names; a Bundle itself is not made to be kept.) */
    static byte[] bytes(Bundle s) {
        try { java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); DataOutputStream o = new DataOutputStream(b); for (String k : s.keySet()) { Object v = s.get(k); if (!(v instanceof byte[])) continue; o.writeUTF(k); o.writeInt(((byte[]) v).length); o.write((byte[]) v); } return b.size() == 0 || b.size() > STATE_MAX ? null : b.toByteArray(); } catch (Exception e) { return null; }
    }
    static Bundle bundle(byte[] b) {
        try { DataInputStream in = new DataInputStream(new java.io.ByteArrayInputStream(b)); Bundle s = new Bundle(); while (in.available() > 0) { String k = in.readUTF(); int n = in.readInt(); if (n < 0 || n > in.available()) return null; byte[] v = new byte[n]; in.readFully(v); s.putByteArray(k, v); } return s.isEmpty() ? null : s; } catch (Exception e) { return null; }
    }
    /** What belongs to no tab open or closed lately goes. */
    static void sweep(Context c, Set<String> ids) {
        STATES.keySet().retainAll(ids); final File a = states(c), b = pics(c);
        IO.execute(() -> { File[] l = a.listFiles(); if (l != null) for (File f : l) if (!ids.contains(f.getName().replace(".part", ""))) f.delete(); l = b.listFiles(); if (l == null) return; long old = System.currentTimeMillis() - 60L * 86400000; for (File f : l) if (f.getName().startsWith("tab-") ? !ids.contains(f.getName().substring(4)) : f.lastModified() < old) f.delete(); });
    }
    /** What was asked for so far, done (the tests wait for it). */
    static void settle() { try { IO.submit(() -> {}).get(); } catch (Exception ignored) {} }
}
