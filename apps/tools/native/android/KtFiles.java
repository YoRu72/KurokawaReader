package app.kurokawa.tools;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.ThumbnailUtils;
import android.os.Build;
import android.os.Environment;
import android.os.StatFs;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The Files add-on's hands on the device: a folder listed fast (one directory stream, the attributes read with each
 * entry — no second call per file — in the order they come; the page sorts), the storages (the phone, SD cards, USB
 * drives, the app's own folder) with their free space, pictures made small, and the operations — copy, move,
 * delete, rename, new folder — run as jobs with their progress told as events (bytes, the file at hand), cancellable,
 * a name taken by another file resolved as the page asks (skip, replace, keep both). A move on one storage is a
 * rename; across storages a copy then a delete. Plain Android, no libraries.
 */
final class KtFiles {
    private KtFiles() {}

    /* ---------- listing ---------- */
    /** The entries of `dir`: name, path, dir, size, mtime, ext, hidden (and a child count for folders when `counts`). */
    static JSONObject list(File dir, boolean counts, boolean hidden) throws Exception {
        JSONObject r = new JSONObject(); JSONArray out = new JSONArray();
        if (!dir.isDirectory()) { r.put("exists", false); r.put("entries", out); return r; }
        Path p = dir.toPath(); int n = 0;
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(p)) {
            for (Path c : ds) {
                String name = c.getFileName().toString(); if (!hidden && name.startsWith(".")) continue;
                BasicFileAttributes a; try { a = Files.readAttributes(c, BasicFileAttributes.class); } catch (IOException e) { continue; }
                JSONObject o = new JSONObject(); o.put("name", name); o.put("path", c.toString()); boolean d = a.isDirectory(); o.put("dir", d);
                o.put("size", d ? 0 : a.size()); o.put("mtime", a.lastModifiedTime().toMillis()); if (!d) o.put("ext", extOf(name)); if (name.startsWith(".")) o.put("hidden", true);
                if (d && counts) { String[] k = c.toFile().list(); o.put("count", k == null ? -1 : k.length); }
                out.put(o); if (++n >= 20000) break;
            }
        }
        r.put("exists", true); r.put("entries", out); r.put("path", dir.getAbsolutePath()); r.put("truncated", n >= 20000);
        return r;
    }
    /** How many items each folder of `paths` holds, for the rows on screen (at most 64 a call; each counted up to 10000, which then means
     *  «10000 or more»; hidden ones counted only when `hidden`). A folder that cannot be read answers -1. The time is bounded (~300 ms): the
     *  folders not reached are left out of the answer — the page asks for them again. */
    static JSONObject counts(JSONArray paths, boolean hidden) throws Exception {
        JSONObject r = new JSONObject(), out = new JSONObject(); long until = System.nanoTime() + 300_000_000L;
        for (int i = 0; i < paths.length() && i < 64; i++) {
            if (System.nanoTime() > until) break;
            String path = paths.optString(i, ""); if (path.isEmpty()) continue; int n = 0;
            try (DirectoryStream<Path> ds = Files.newDirectoryStream(new File(path).toPath())) {
                for (Path c : ds) { if (!hidden && c.getFileName().toString().startsWith(".")) continue; if (++n >= 10000) break; }
                out.put(path, n);
            } catch (Exception e) { out.put(path, -1); }
        }
        r.put("counts", out); return r;
    }
    static String extOf(String name) { return KtFileJobs.extOf(name); }
    static String mimeOf(String name) { String e = extOf(name); String m = e.isEmpty() ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(e); if (m == null) m = KtStream.mimeOf(name); return m == null || m.isEmpty() ? "application/octet-stream" : m; }

    /** One file or folder up close: its size (a folder's counted whole, with how many files and folders), times, kind. */
    static JSONObject stat(File f, AtomicBoolean cancel) throws Exception { return stat(f, cancel, false); }
    /** `shallow`: a folder's own facts only (can it be written to?), its contents not walked. */
    static JSONObject stat(File f, AtomicBoolean cancel, boolean shallow) throws Exception {
        JSONObject o = new JSONObject(); o.put("name", f.getName()); o.put("path", f.getAbsolutePath()); o.put("exists", f.exists()); o.put("dir", f.isDirectory()); o.put("mtime", f.lastModified());
        o.put("readable", f.canRead()); o.put("writable", f.canWrite()); o.put("hidden", f.getName().startsWith("."));
        if (f.isDirectory() && shallow) o.put("size", 0);
        else if (f.isDirectory()) { long[] t = { 0, 0, 0 }; walkSize(f, t, cancel); o.put("size", t[0]); o.put("files", t[1]); o.put("folders", t[2]); }
        else { o.put("size", f.length()); o.put("ext", extOf(f.getName())); o.put("mime", mimeOf(f.getName())); }
        return o;
    }

    /* ---------- the storages ---------- */
    /** Every storage the phone has: the app's folder, the phone's own storage, each SD card and USB drive, with free
     *  and total space; and whether the app may read everything (All files access) — else only its own folders. */
    static JSONObject roots(Context ctx, File appDir) throws Exception {
        JSONObject r = new JSONObject(); JSONArray a = new JSONArray();
        boolean all = Build.VERSION.SDK_INT < 30 ? ctx.checkSelfPermission(android.Manifest.permission.READ_EXTERNAL_STORAGE) == android.content.pm.PackageManager.PERMISSION_GRANTED : Environment.isExternalStorageManager();
        r.put("allFiles", all);
        a.put(root("app", appDir, "Kurokawa", true));
        File ext = Environment.getExternalStorageDirectory(); if (ext != null) a.put(root("phone", ext, null, all));
        for (File f : ctx.getExternalFilesDirs(null)) {
            if (f == null) continue; String p = f.getAbsolutePath(); int i = p.indexOf("/Android/"); if (i <= 0) continue; File vol = new File(p.substring(0, i));
            if (ext != null && vol.getAbsolutePath().equals(ext.getAbsolutePath())) continue;
            boolean removable = true; try { removable = Environment.isExternalStorageRemovable(f); } catch (Exception ignored) {}
            a.put(root(removable ? "sd" : "phone2", vol, null, all).put("appFolder", f.getAbsolutePath()));
        }
        // (Drives mounted at /storage that the system did not list for the app — a USB stick on some phones.)
        File st = new File("/storage"); File[] ks = st.listFiles();
        if (ks != null) for (File k : ks) { String n = k.getName(); if (n.equals("emulated") || n.equals("self") || !k.isDirectory() || !k.canRead()) continue; boolean had = false; for (int i = 0; i < a.length(); i++) if (a.getJSONObject(i).optString("path").equals(k.getAbsolutePath())) had = true; if (!had) a.put(root("usb", k, null, all)); }
        r.put("roots", a); return r;
    }
    private static JSONObject root(String kind, File f, String name, boolean readable) throws Exception {
        JSONObject o = new JSONObject(); o.put("kind", kind); o.put("path", f.getAbsolutePath()); o.put("name", name == null ? f.getName() : name); o.put("readable", readable && f.canRead());
        try { StatFs s = new StatFs(f.getAbsolutePath()); o.put("free", s.getAvailableBytes()); o.put("total", s.getTotalBytes()); } catch (Exception ignored) {}
        return o;
    }

    /* ---------- a small picture of a file (a photo, a video's frame, an app's icon) ---------- */
    static final Map<String, String> thumbs = new ConcurrentHashMap<>();
    /** A small picture inside an archive, as a data: URL (pictures only; the entry is decoded from its stream). */
    static String archiveThumb(File f, String password, String entry, int px) {
        if (!entry.toLowerCase(java.util.Locale.ROOT).matches(".*\\.(jpe?g|png|webp|gif|bmp)$")) return null;
        try (KtArchive.Opened o = KtArchive.open(f, password, entry)) {
            if (o.size > 24L << 20) return null;
            byte[] bytes = new byte[(int) Math.max(0, o.size)]; int at = 0; while (at < bytes.length) { int n = o.in.read(bytes, at, bytes.length - at); if (n <= 0) break; at += n; }
            android.graphics.BitmapFactory.Options bo = new android.graphics.BitmapFactory.Options(); bo.inJustDecodeBounds = true; android.graphics.BitmapFactory.decodeByteArray(bytes, 0, at, bo);
            int s = 1; while (bo.outWidth / s > px * 2 && bo.outHeight / s > px * 2) s *= 2;
            android.graphics.BitmapFactory.Options b2 = new android.graphics.BitmapFactory.Options(); b2.inSampleSize = s; android.graphics.Bitmap full = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, at, b2); if (full == null) return null;
            android.graphics.Bitmap b = android.media.ThumbnailUtils.extractThumbnail(full, px, px, android.media.ThumbnailUtils.OPTIONS_RECYCLE_INPUT);
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream(); b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, out); b.recycle();
            return "data:image/jpeg;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP);
        } catch (Throwable e) { return null; }
    }

    /** A picture the web view cannot draw itself (HEIC/HEIF; a TIFF when the decoder knows it) decoded whole to a JPEG in the cache; its path. */
    static File decode(Context ctx, File f) throws Exception {
        File dir = new File(ctx.getCacheDir(), "kt-decoded"); dir.mkdirs();
        File out = new File(dir, Integer.toHexString((f.getAbsolutePath() + "|" + f.lastModified()).hashCode()) + ".jpg"); if (out.length() > 0) return out;
        Bitmap b = null;
        if (Build.VERSION.SDK_INT >= 28) { try { android.graphics.ImageDecoder.Source src = android.graphics.ImageDecoder.createSource(f); b = android.graphics.ImageDecoder.decodeBitmap(src, (dec, info, s) -> { dec.setAllocator(android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE); int w = info.getSize().getWidth(), h = info.getSize().getHeight(); int max = 4096; if (w > max || h > max) { float k = Math.min(max / (float) w, max / (float) h); dec.setTargetSize(Math.round(w * k), Math.round(h * k)); } }); } catch (Throwable e) { android.util.Log.w("KtFiles", "decode: " + e); } }
        if (b == null) b = BitmapFactory.decodeFile(f.getAbsolutePath());
        if (b == null) throw new java.io.IOException("undecodable");
        try (java.io.FileOutputStream o = new java.io.FileOutputStream(out)) { b.compress(Bitmap.CompressFormat.JPEG, 92, o); } finally { b.recycle(); }
        File[] old = dir.listFiles(); if (old != null && old.length > 40) { java.util.Arrays.sort(old, (x, y) -> Long.compare(x.lastModified(), y.lastModified())); for (int i = 0; i < old.length - 30; i++) old[i].delete(); }
        return out;
    }
    /* ---------- the small pictures kept on disk, by path, time and size (and the picture's size), so a folder seen once
       shows its pictures at once next time — and a changed file is drawn again ---------- */
    static File thumbFile(Context ctx, String key) {
        File dir = new File(ctx.getCacheDir(), "kt-thumbs"); if (!dir.isDirectory()) dir.mkdirs();
        String name;
        try { byte[] d = java.security.MessageDigest.getInstance("SHA-1").digest(key.getBytes("UTF-8")); StringBuilder sb = new StringBuilder(); for (byte x : d) sb.append(String.format(Locale.ROOT, "%02x", x)); name = sb.toString(); }
        catch (Exception e) { name = Integer.toHexString(key.hashCode()) + "-" + key.length(); }
        return new File(dir, name + ".img");
    }
    /** A kept picture as a data: URL, or null. */
    static String diskThumb(Context ctx, String key) {
        try {
            File f = thumbFile(ctx, key); long n = f.length(); if (n <= 0 || n > (4L << 20)) return null;
            byte[] b = new byte[(int) n]; int at = 0; try (FileInputStream in = new FileInputStream(f)) { while (at < b.length) { int k = in.read(b, at, b.length - at); if (k <= 0) break; at += k; } }
            if (at != b.length) return null;
            f.setLastModified(System.currentTimeMillis());
            boolean png = b.length > 4 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G';
            return (png ? "data:image/png;base64," : "data:image/jpeg;base64,") + Base64.encodeToString(b, Base64.NO_WRAP);
        } catch (Throwable e) { return null; }
    }
    private static long thumbsTrimmedAt = 0;
    /** A picture kept; the oldest let go once there are too many. */
    static void keepThumb(Context ctx, String key, byte[] bytes) {
        try {
            File f = thumbFile(ctx, key); try (FileOutputStream o = new FileOutputStream(f)) { o.write(bytes); }
            long now = System.currentTimeMillis(); if (now - thumbsTrimmedAt < 60000) return; thumbsTrimmedAt = now;
            File[] all = f.getParentFile().listFiles(); if (all == null || all.length <= 3000) return;
            java.util.Arrays.sort(all, (x, y) -> Long.compare(x.lastModified(), y.lastModified()));
            for (int i = 0; i < all.length - 2400; i++) all[i].delete();
        } catch (Throwable ignored) {}
    }
    /** Android's own small picture of a photo or a video, from its media index (a file the app may not open itself). */
    static Bitmap mediaStoreThumb(Context ctx, File f, int px, boolean video) {
        if (Build.VERSION.SDK_INT < 29) return null;
        android.net.Uri table = video ? android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI : android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
        try (android.database.Cursor c = ctx.getContentResolver().query(table, new String[] { android.provider.MediaStore.MediaColumns._ID }, android.provider.MediaStore.MediaColumns.DATA + "=?", new String[] { f.getAbsolutePath() }, null)) {
            if (c == null || !c.moveToFirst()) return null;
            return ctx.getContentResolver().loadThumbnail(android.content.ContentUris.withAppendedId(table, c.getLong(0)), new android.util.Size(px, px), null);
        } catch (Throwable e) { return null; }
    }
    /** A video's picture for a list or a poster, never the web view's player: the system's frame reader at 10 s, then
     *  15 s, then the start (each held to the video's length), a frame mostly of one colour — a fade, a black opening —
     *  passed over for the next and kept only when none is better; when the reader gets nothing (a codec or a container
     *  it lacks: HEVC 10-bit, many Matroska files), one frame decoded by the ffmpeg pack. At most `px` on its longer side. */
    static Bitmap videoFrame(Context ctx, File f, int px) {
        Bitmap solid = null;
        android.media.MediaMetadataRetriever r = new android.media.MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath());
            long dur = -1; try { String d = r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION); if (d != null) dur = Long.parseLong(d); } catch (Throwable ignored) {}
            for (long at : new long[] { 10_000_000L, 15_000_000L, 0L }) {
                long us = dur > 0 ? Math.min(at, Math.max(0L, dur - 100L) * 1000L) : at;
                Bitmap b = null;
                if (Build.VERSION.SDK_INT >= 27) { try { b = r.getScaledFrameAtTime(us, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC, px, px); } catch (Throwable ignored) {} }
                if (b == null) { try { b = fitMax(r.getFrameAtTime(us, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC), px); } catch (Throwable ignored) {} }
                if (b == null) continue;
                if (mostlyOneColour(b)) { if (solid != null) solid.recycle(); solid = b; continue; }
                if (solid != null) solid.recycle();
                return b;
            }
        } catch (Throwable ignored) {
        } finally { try { r.release(); } catch (Throwable ignored) {} }
        if (solid != null) return solid;
        return ffmpegFrame(ctx, f, px);
    }
    /** One frame by the ffmpeg pack (10 s in, else the start), at most `px` a side; null without the pack or a frame. */
    static Bitmap ffmpegFrame(Context ctx, File f, int px) {
        if (KtPacks.installed(ctx, "ffmpeg") == null) return null;
        File out = new File(ctx.getCacheDir(), "kt-frame-" + System.nanoTime() + ".jpg");
        try {
            for (String at : new String[] { "10", "0" }) {
                java.util.List<String> a = java.util.Arrays.asList("-hide_banner", "-nostdin", "-v", "error", "-y", "-ss", at, "-i", f.getAbsolutePath(), "-an", "-sn", "-dn", "-frames:v", "1",
                    "-vf", "scale='min(" + px + ",iw)':'min(" + px + ",ih)':force_original_aspect_ratio=decrease", "-q:v", "4", "-f", "image2", "-update", "1", out.getAbsolutePath());
                final Process p = KtPacks.command(ctx, KtPacks.ffmpegBin(ctx), a).redirectErrorStream(true).start();
                Thread guard = new Thread(() -> { try { Thread.sleep(20000); p.destroy(); } catch (InterruptedException ignored) {} }, "kt-frame-guard"); guard.setDaemon(true); guard.start();
                try (InputStream in = p.getInputStream()) { byte[] buf = new byte[4096]; while (in.read(buf) > 0) { /* drained */ } }
                p.waitFor(); guard.interrupt();
                if (out.length() > 0) { Bitmap b = BitmapFactory.decodeFile(out.getAbsolutePath()); if (b != null) return b; }
            }
        } catch (Throwable ignored) {
        } finally { out.delete(); }
        return null;
    }
    private static Bitmap fitMax(Bitmap b, int px) {
        if (b == null || (b.getWidth() <= px && b.getHeight() <= px)) return b;
        float k = (float) px / Math.max(b.getWidth(), b.getHeight());
        Bitmap s = Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * k)), Math.max(1, Math.round(b.getHeight() * k)), true);
        if (s != b) b.recycle();
        return s;
    }
    /** Whether 70% of a 10×10 grid inside the frame's middle (a tenth in from each edge) is within 30 of its first colour. */
    static boolean mostlyOneColour(Bitmap b) {
        int w = b.getWidth(), h = b.getHeight(); if (w <= 0 || h <= 0) return false;
        int mx = w / 10, my = h / 10, sx = (w - 2 * mx) / 10, sy = (h - 2 * my) / 10; if (sx <= 0 || sy <= 0) return false;
        int ref = b.getPixel(mx, my), same = 0, n = 0;
        for (int x = 0; x < 10; x++) for (int y = 0; y < 10; y++) {
            int c = b.getPixel(mx + x * sx, my + y * sy); n++;
            if (Math.abs(((c >> 16) & 0xff) - ((ref >> 16) & 0xff)) <= 30 && Math.abs(((c >> 8) & 0xff) - ((ref >> 8) & 0xff)) <= 30 && Math.abs((c & 0xff) - (ref & 0xff)) <= 30) same++;
        }
        return n > 0 && same >= 0.7f * n;
    }
    static String thumb(Context ctx, File f, int px) {
        String key = f.getAbsolutePath() + "|" + f.lastModified() + "|" + f.length() + "|" + px; String had = thumbs.get(key); if (had != null) return had;
        String kept = diskThumb(ctx, key); if (kept != null) { if (thumbs.size() > 600) thumbs.clear(); thumbs.put(key, kept); return kept; }
        Bitmap b = null; String name = f.getName().toLowerCase(Locale.ROOT); boolean isVideo = false, isImage = false;
        try {
            if (name.matches(".*\\.(jpe?g|png|webp|gif|bmp|heic|heif|hif|avif|tiff?|ico|wbmp)$")) { isImage = true;
                BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeFile(f.getAbsolutePath(), o);
                int s = 1; while (o.outWidth / s > px * 2 && o.outHeight / s > px * 2) s *= 2;
                BitmapFactory.Options o2 = new BitmapFactory.Options(); o2.inSampleSize = s; Bitmap full = BitmapFactory.decodeFile(f.getAbsolutePath(), o2);
                if (full == null && Build.VERSION.SDK_INT >= 28) { try { full = android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(f), (dec, info, s2) -> { dec.setAllocator(android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE); dec.setTargetSampleSize(Math.max(1, Math.min(info.getSize().getWidth(), info.getSize().getHeight()) / Math.max(1, px * 2))); }); } catch (Throwable ignored) {} }
                if (full != null) { b = ThumbnailUtils.extractThumbnail(full, px, px, ThumbnailUtils.OPTIONS_RECYCLE_INPUT); }
            } else if (name.matches(".*\\.(mp4|mkv|webm|m4v|mov|avi|3gp|ts|m2ts|mts|flv|wmv)$")) { isVideo = true;
                b = videoFrame(ctx, f, px);
            } else if (name.endsWith(".apk")) {
                android.content.pm.PackageInfo pi = ctx.getPackageManager().getPackageArchiveInfo(f.getAbsolutePath(), 0);
                if (pi != null) { pi.applicationInfo.sourceDir = f.getAbsolutePath(); pi.applicationInfo.publicSourceDir = f.getAbsolutePath(); android.graphics.drawable.Drawable d = pi.applicationInfo.loadIcon(ctx.getPackageManager()); b = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888); android.graphics.Canvas c = new android.graphics.Canvas(b); d.setBounds(0, 0, px, px); d.draw(c); }
            }
        } catch (Throwable ignored) {}
        // (A file the app cannot decode itself — not readable to it, a format its decoder lacks —: Android's own picture.)
        if (b == null && (isImage || isVideo)) b = mediaStoreThumb(ctx, f, px, isVideo);
        if (b == null) return null;
        ByteArrayOutputStream bo = new ByteArrayOutputStream(); b.compress(name.endsWith(".apk") || name.endsWith(".png") ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 80, bo); b.recycle();
        byte[] bytes = bo.toByteArray(); keepThumb(ctx, key, bytes);
        String url = "data:image/" + (name.endsWith(".apk") || name.endsWith(".png") ? "png" : "jpeg") + ";base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
        if (thumbs.size() > 600) thumbs.clear(); thumbs.put(key, url); return url;
    }

    /* ---------- the jobs: copy, move, delete (in KtFileJobs, plain Java the native tests run) ---------- */
    interface Events extends KtFileJobs.Events {}
    static void cancel(String id) { KtFileJobs.cancel(id); }
    static void answer(String id, String what) { KtFileJobs.answer(id, what); }
    // (Stage M5: by way of KtFileExec — the classic KtFileJobs.run unless «File jobs engine: Rust» is chosen.)
    static void run(String id, String op, List<File> paths, File dest, String conflict, Events ev) { KtFileExec.run(id, op, paths, dest, conflict, ev); }
    static File keepBoth(File to) { return KtFileJobs.keepBoth(to); }
    private static void walkSize(File d, long[] t, AtomicBoolean cancel) { KtFileJobs.walkSize(d, t, cancel); }
    private static void deleteTree(File f) throws Exception { KtFileJobs.deleteTree(f, new KtFileJobs.Job("x"), new long[2], new long[2], null, new long[1]); }

    /* ---------- the collections: the phone's media index by kind, and what changed last ---------- */
    /** `kind`: recent | image | audio | video | doc | apk | archive — the files of that kind from Android's media index, newest first. */
    static JSONArray collection(Context ctx, String kind, int limit) {
        JSONArray out = new JSONArray();
        android.net.Uri uri = android.provider.MediaStore.Files.getContentUri("external");
        String sel = null; String[] args = null;
        switch (kind) {
            case "image": sel = android.provider.MediaStore.Files.FileColumns.MEDIA_TYPE + "=" + android.provider.MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE; break;
            case "audio": sel = android.provider.MediaStore.Files.FileColumns.MEDIA_TYPE + "=" + android.provider.MediaStore.Files.FileColumns.MEDIA_TYPE_AUDIO; break;
            case "video": sel = android.provider.MediaStore.Files.FileColumns.MEDIA_TYPE + "=" + android.provider.MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO; break;
            case "doc": sel = "(" + android.provider.MediaStore.Files.FileColumns.MIME_TYPE + " LIKE 'application/pdf' OR " + android.provider.MediaStore.Files.FileColumns.MIME_TYPE + " LIKE 'application/epub%' OR " + android.provider.MediaStore.Files.FileColumns.MIME_TYPE + " LIKE 'application/vnd.openxmlformats%' OR " + android.provider.MediaStore.Files.FileColumns.MIME_TYPE + " LIKE 'application/msword' OR " + android.provider.MediaStore.Files.FileColumns.MIME_TYPE + " LIKE 'text/%' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.epub' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.pdf')"; break;
            case "apk": sel = "(" + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.apk' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.apks' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.xapk' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.apkm')"; break;
            case "archive": sel = "(" + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.zip' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.7z' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.rar' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.tar' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.gz' OR " + android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE '%.xz')"; break;
            default: sel = android.provider.MediaStore.Files.FileColumns.MEDIA_TYPE + "!=" + android.provider.MediaStore.Files.FileColumns.MEDIA_TYPE_NONE + " OR " + android.provider.MediaStore.Files.FileColumns.MIME_TYPE + " IS NOT NULL";
        }
        String[] cols = { android.provider.MediaStore.Files.FileColumns.DATA, android.provider.MediaStore.Files.FileColumns.DISPLAY_NAME, android.provider.MediaStore.Files.FileColumns.SIZE, android.provider.MediaStore.Files.FileColumns.DATE_MODIFIED };
        try (android.database.Cursor c = ctx.getContentResolver().query(uri, cols, sel, args, android.provider.MediaStore.Files.FileColumns.DATE_MODIFIED + " DESC")) {
            if (c != null) while (c.moveToNext() && out.length() < limit) {
                String path = c.getString(0); if (path == null) continue; File f = new File(path); if (!f.isFile()) continue;
                JSONObject o = new JSONObject(); String name = c.getString(1) == null ? f.getName() : c.getString(1); o.put("name", name); o.put("path", path); o.put("dir", false); o.put("size", c.getLong(2)); o.put("mtime", c.getLong(3) * 1000); o.put("ext", extOf(name)); out.put(o);
            }
        } catch (Exception ignored) {}
        return out;
    }

    /* ---------- the recycle bin: a hidden folder on each storage, each item with where it came from ---------- */
    static final String TRASH = ".kurokawa-trash";
    /** The storage root `f` lies on (the phone's, a card's) — where its bin is. */
    static File trashDirFor(Context ctx, File f) {
        String p; try { p = f.getCanonicalPath(); } catch (IOException e) { p = f.getAbsolutePath(); }
        File best = null; try { JSONArray rs = roots(ctx, KtEngine.defaultDirOf(ctx)).getJSONArray("roots"); for (int i = 0; i < rs.length(); i++) { String rp = rs.getJSONObject(i).optString("path"); String kind = rs.getJSONObject(i).optString("kind"); if (kind.equals("app")) continue; if (p.equals(rp) || p.startsWith(rp + "/")) if (best == null || rp.length() > best.getAbsolutePath().length()) best = new File(rp); } } catch (Exception ignored) {}
        if (best == null) best = Environment.getExternalStorageDirectory();
        return new File(best, TRASH);
    }
    /** `paths` moved into their storages' bins (a rename; copied and deleted across storages), each with a note of where it was. */
    static JSONObject trash(Context ctx, List<File> paths, AtomicBoolean cancel) throws Exception {
        JSONArray moved = new JSONArray(), failed = new JSONArray(), failedPaths = new JSONArray();
        for (File f : paths) {
            if (cancel != null && cancel.get()) break;
            try {
                File bin = trashDirFor(ctx, f); if (!bin.isDirectory() && !bin.mkdirs()) throw new IOException("cannot make the bin");
                try { new File(bin, ".nomedia").createNewFile(); } catch (IOException ignored) {}
                String id = System.currentTimeMillis() + "-" + Integer.toHexString(f.getAbsolutePath().hashCode()); File slot = new File(bin, id); if (!slot.mkdirs()) throw new IOException("cannot make the slot");
                File to = new File(slot, f.getName()); long size = f.isFile() ? f.length() : 0;
                // (The note first: a move across storages that stops half way leaves what did arrive restorable from the bin.)
                JSONObject meta = new JSONObject(); meta.put("from", f.getAbsolutePath()); meta.put("name", f.getName()); meta.put("at", System.currentTimeMillis()); meta.put("dir", f.isDirectory()); meta.put("size", size);
                try (OutputStream o = new FileOutputStream(new File(slot, ".meta.json"))) { o.write(meta.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
                if (!f.renameTo(to)) { try { KtFileJobs.moveWhole(f, to); } catch (Exception e) { if (!to.exists()) deleteTree(slot); throw e; } }
                moved.put(f.getAbsolutePath());
            } catch (Exception e) { failed.put(f.getName() + ": " + e.getMessage()); failedPaths.put(f.getAbsolutePath()); }
        }
        JSONObject r = new JSONObject(); r.put("moved", moved); r.put("failed", failed); r.put("failedPaths", failedPaths); return r;
    }
    /** What the bins hold, newest first: the slot, the name, where it was, when, the size. */
    static JSONArray trashList(Context ctx) throws Exception {
        JSONArray out = new JSONArray(); JSONArray rs = roots(ctx, KtEngine.defaultDirOf(ctx)).getJSONArray("roots");
        for (int i = 0; i < rs.length(); i++) {
            if (rs.getJSONObject(i).optString("kind").equals("app")) continue; File bin = new File(rs.getJSONObject(i).optString("path"), TRASH); File[] slots = bin.listFiles(); if (slots == null) continue;
            for (File slot : slots) { if (!slot.isDirectory()) continue; File mf = new File(slot, ".meta.json"); if (!mf.isFile()) continue; try { JSONObject m = new JSONObject(head(mf, 65536)); m.put("slot", slot.getAbsolutePath()); File item = new File(slot, m.optString("name")); m.put("path", item.getAbsolutePath()); m.put("exists", item.exists()); if (item.isFile()) m.put("size", item.length()); out.put(m); } catch (Exception ignored) {} }
        }
        List<JSONObject> l = new ArrayList<>(); for (int i = 0; i < out.length(); i++) l.add(out.getJSONObject(i)); l.sort((a, b) -> Long.compare(b.optLong("at"), a.optLong("at")));
        JSONArray sorted = new JSONArray(); for (JSONObject o : l) sorted.put(o); return sorted;
    }
    /** A slot's item put back where it came from (beside it under another name when the place is taken). */
    static JSONObject trashRestore(File slot) throws Exception {
        JSONObject m = new JSONObject(head(new File(slot, ".meta.json"), 65536)); File item = new File(slot, m.optString("name")); File to = new File(m.optString("from"));
        if (to.getParentFile() != null && !to.getParentFile().isDirectory()) to.getParentFile().mkdirs();
        if (to.exists()) to = keepBoth(to);
        if (!item.renameTo(to)) KtFileJobs.moveWhole(item, to);
        deleteTree(slot);
        JSONObject r = new JSONObject(); r.put("path", to.getAbsolutePath()); return r;
    }
    /** Slots deleted for good: the ones named, or all, or those older than `olderThanMs`. */
    static int trashEmpty(Context ctx, List<File> slots, long olderThanMs) throws Exception {
        int n = 0;
        if (slots != null) { for (File s : slots) { deleteTree(s); n++; } return n; }
        JSONArray all = trashList(ctx); long now = System.currentTimeMillis();
        for (int i = 0; i < all.length(); i++) { JSONObject m = all.getJSONObject(i); if (olderThanMs <= 0 || now - m.optLong("at") > olderThanMs) { deleteTree(new File(m.optString("slot"))); n++; } }
        return n;
    }

    /* ---------- what a file says about itself: a photo's EXIF, a recording's tags, an app's name and version ---------- */
    static JSONObject meta(Context ctx, File f) throws Exception {
        JSONObject o = new JSONObject(); String n = f.getName().toLowerCase(Locale.ROOT);
        if (n.matches(".*\\.(jpe?g|png|webp|heic|dng|tiff?)$")) {
            try {
                android.media.ExifInterface ex = new android.media.ExifInterface(f.getAbsolutePath()); JSONObject e = new JSONObject();
                String[][] tags = { { "make", android.media.ExifInterface.TAG_MAKE }, { "model", android.media.ExifInterface.TAG_MODEL }, { "aperture", android.media.ExifInterface.TAG_F_NUMBER }, { "exposure", android.media.ExifInterface.TAG_EXPOSURE_TIME }, { "iso", android.media.ExifInterface.TAG_ISO_SPEED_RATINGS }, { "focal", android.media.ExifInterface.TAG_FOCAL_LENGTH }, { "flash", android.media.ExifInterface.TAG_FLASH }, { "whiteBalance", android.media.ExifInterface.TAG_WHITE_BALANCE }, { "taken", android.media.ExifInterface.TAG_DATETIME_ORIGINAL }, { "software", android.media.ExifInterface.TAG_SOFTWARE }, { "width", android.media.ExifInterface.TAG_IMAGE_WIDTH }, { "height", android.media.ExifInterface.TAG_IMAGE_LENGTH }, { "orientation", android.media.ExifInterface.TAG_ORIENTATION } };
                for (String[] t : tags) { String v = ex.getAttribute(t[1]); if (v != null && !v.isEmpty()) e.put(t[0], v); }
                float[] ll = new float[2]; if (ex.getLatLong(ll)) { e.put("lat", ll[0]); e.put("lon", ll[1]); }
                if (!e.has("width")) { BitmapFactory.Options bo = new BitmapFactory.Options(); bo.inJustDecodeBounds = true; BitmapFactory.decodeFile(f.getAbsolutePath(), bo); if (bo.outWidth > 0) { e.put("width", bo.outWidth); e.put("height", bo.outHeight); } }
                o.put("exif", e);
            } catch (Exception ignored) {}
        } else if (n.matches(".*\\.(mp3|m4a|flac|ogg|opus|wav|aac|wma|mp4|mkv|webm|m4v|mov|avi|3gp|ts)$")) {
            android.media.MediaMetadataRetriever r = new android.media.MediaMetadataRetriever();
            try {
                r.setDataSource(f.getAbsolutePath()); JSONObject m = new JSONObject();
                int[][] keys = { { android.media.MediaMetadataRetriever.METADATA_KEY_TITLE }, { android.media.MediaMetadataRetriever.METADATA_KEY_ARTIST }, { android.media.MediaMetadataRetriever.METADATA_KEY_ALBUM }, { android.media.MediaMetadataRetriever.METADATA_KEY_GENRE }, { android.media.MediaMetadataRetriever.METADATA_KEY_YEAR }, { android.media.MediaMetadataRetriever.METADATA_KEY_DURATION }, { android.media.MediaMetadataRetriever.METADATA_KEY_BITRATE }, { android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH }, { android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT }, { android.media.MediaMetadataRetriever.METADATA_KEY_MIMETYPE } };
                String[] names = { "title", "artist", "album", "genre", "year", "duration", "bitrate", "width", "height", "mime" };
                for (int i = 0; i < keys.length; i++) { String v = r.extractMetadata(keys[i][0]); if (v != null && !v.isEmpty()) m.put(names[i], v); }
                o.put("media", m);
            } catch (Exception ignored) {} finally { try { r.release(); } catch (Exception ignored) {} }
        } else if (n.endsWith(".apk")) {
            try { android.content.pm.PackageInfo pi = ctx.getPackageManager().getPackageArchiveInfo(f.getAbsolutePath(), 0); if (pi != null) { pi.applicationInfo.sourceDir = f.getAbsolutePath(); pi.applicationInfo.publicSourceDir = f.getAbsolutePath(); JSONObject a = new JSONObject(); a.put("label", String.valueOf(ctx.getPackageManager().getApplicationLabel(pi.applicationInfo))); a.put("package", pi.packageName); a.put("version", pi.versionName == null ? "" : pi.versionName); a.put("minSdk", Build.VERSION.SDK_INT >= 24 ? pi.applicationInfo.minSdkVersion : 0); a.put("targetSdk", pi.applicationInfo.targetSdkVersion); try { android.content.pm.PackageInfo inst = ctx.getPackageManager().getPackageInfo(pi.packageName, 0); a.put("installedVersion", inst.versionName); } catch (Exception ignored) {} o.put("apk", a); } } catch (Exception ignored) {}
        }
        return o;
    }
    /** Text written to a file (the editor's save), by way of a part file. */
    static void write(File f, String text) throws IOException {
        File part = new File(f.getParentFile(), f.getName() + ".ktpart");
        try (OutputStream o = new FileOutputStream(part)) { o.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
        if (f.exists() && !f.delete()) { part.delete(); throw new IOException("cannot replace"); } if (!part.renameTo(f)) { part.delete(); throw new IOException("cannot write"); }
    }

    /* ---------- the storage analyzer: what takes the room, what is doubled, old, screenshots, leftovers ---------- */
    static final class Seen { final File f; final long size; Seen(File f, long size) { this.f = f; this.size = size; } }
    static JSONObject analyze(File root, AtomicBoolean cancel, Events progress) throws Exception {
        List<Seen> all = new ArrayList<>(); Map<String, long[]> byKind = new LinkedHashMap<>(); Map<String, long[]> byFolder = new LinkedHashMap<>();
        long[] count = { 0 }; long[] lastTold = { 0 };
        walkAnalyze(root, root, all, byKind, byFolder, count, cancel, progress, lastTold, 0);
        JSONObject r = new JSONObject(); long total = 0; for (Seen x : all) total += x.size; r.put("total", total); r.put("files", all.size());
        all.sort((a, b) -> Long.compare(b.size, a.size));
        r.put("largest", seenList(all.subList(0, Math.min(60, all.size()))));
        long year = System.currentTimeMillis() - 365L * 86400000; List<Seen> old = new ArrayList<>(); for (Seen x : all) if (x.f.lastModified() < year && x.size > 1 << 20) old.add(x); r.put("old", seenList(old.subList(0, Math.min(60, old.size()))));
        List<Seen> shots = new ArrayList<>(); for (Seen x : all) { String p = x.f.getAbsolutePath(); if (p.contains("/Screenshots/") || x.f.getName().toLowerCase(Locale.ROOT).startsWith("screenshot")) shots.add(x); } r.put("screenshots", seenList(shots.subList(0, Math.min(200, shots.size())))); long sh = 0; for (Seen x : shots) sh += x.size; r.put("screenshotsSize", sh); r.put("screenshotsCount", shots.size());
        List<Seen> temp = new ArrayList<>(); for (Seen x : all) { String n = x.f.getName().toLowerCase(Locale.ROOT); String p = x.f.getAbsolutePath(); if (n.endsWith(".part") || n.endsWith(".ktpart") || n.endsWith(".tmp") || n.endsWith(".temp") || n.endsWith(".crdownload") || n.endsWith(".log") || p.contains("/cache/") || p.contains("/.cache/") || p.contains("/.thumbnails/") || p.contains("/.trash") || p.contains("/.kurokawa-trash/")) temp.add(x); } r.put("temp", seenList(temp.subList(0, Math.min(200, temp.size())))); long tp = 0; for (Seen x : temp) tp += x.size; r.put("tempSize", tp); r.put("tempCount", temp.size());
        List<Seen> apks = new ArrayList<>(); for (Seen x : all) if (x.f.getName().toLowerCase(Locale.ROOT).matches(".*\\.(apk|apks|xapk|apkm)$")) apks.add(x); r.put("apks", seenList(apks.subList(0, Math.min(60, apks.size()))));
        // (Doubles: the same size, then the same first, middle and last pieces, then the same whole hash — only then are
        // two the same; the page ticks all but one of each group for deletion. Whole hashes read 4 GB at most.)
        Map<Long, List<Seen>> bySize = new java.util.HashMap<>(); for (Seen x : all) if (x.size >= 64 << 10) bySize.computeIfAbsent(x.size, k -> new ArrayList<>()).add(x);
        JSONArray dups = new JSONArray(); long dupSize = 0; int groups = 0; long[] budget = { 4L << 30 };
        for (List<Seen> l : bySize.values()) { if (l.size() < 2 || (cancel != null && cancel.get()) || groups >= 80) continue; Map<String, List<File>> byHash = new java.util.HashMap<>(); for (Seen x : l) { String hsh = quickHash(x.f); if (hsh != null) byHash.computeIfAbsent(hsh, k -> new ArrayList<>()).add(x.f); } for (List<File> alike : byHash.values()) { if (groups >= 80) break; for (List<File> same : KtFileJobs.sameBytes(alike, cancel, budget)) { if (groups >= 80) break; List<Seen> g = new ArrayList<>(); for (File f : same) g.add(new Seen(f, l.get(0).size)); JSONObject o = new JSONObject(); o.put("size", g.get(0).size); o.put("files", seenList(g)); dups.put(o); dupSize += g.get(0).size * (g.size() - 1); groups++; } } }
        r.put("duplicates", dups); r.put("duplicatesSize", dupSize);
        JSONArray kinds = new JSONArray(); for (Map.Entry<String, long[]> e : byKind.entrySet()) { JSONObject o = new JSONObject(); o.put("kind", e.getKey()); o.put("size", e.getValue()[0]); o.put("count", e.getValue()[1]); kinds.put(o); } r.put("kinds", kinds);
        List<Map.Entry<String, long[]>> folders = new ArrayList<>(byFolder.entrySet()); folders.sort((a, b) -> Long.compare(b.getValue()[0], a.getValue()[0]));
        JSONArray fa = new JSONArray(); for (Map.Entry<String, long[]> e : folders.subList(0, Math.min(40, folders.size()))) { JSONObject o = new JSONObject(); o.put("path", e.getKey()); o.put("size", e.getValue()[0]); o.put("count", e.getValue()[1]); fa.put(o); } r.put("folders", fa);
        return r;
    }
    private static JSONArray seenList(List<Seen> l) throws Exception { JSONArray a = new JSONArray(); for (Seen x : l) { JSONObject o = new JSONObject(); o.put("name", x.f.getName()); o.put("path", x.f.getAbsolutePath()); o.put("size", x.size); o.put("mtime", x.f.lastModified()); o.put("dir", false); o.put("ext", extOf(x.f.getName())); a.put(o); } return a; }
    static String kindOf(String name) { String e = extOf(name); if (e.matches("jpe?g|png|gif|webp|bmp|heic|avif|svg")) return "image"; if (e.matches("mp3|m4a|flac|ogg|opus|wav|aac|wma")) return "audio"; if (e.matches("mp4|mkv|webm|m4v|mov|avi|ts|m2ts|flv|wmv|3gp")) return "video"; if (e.matches("pdf|epub|mobi|azw3?|docx?|xlsx?|pptx?|txt|md|rtf|odt|cbz|cbr")) return "doc"; if (e.matches("zip|7z|rar|tar|gz|tgz|xz|bz2|zst|lz4|iso|001")) return "archive"; if (e.matches("apk|apks|xapk|apkm")) return "apk"; return "other"; }
    private static void walkAnalyze(File root, File d, List<Seen> all, Map<String, long[]> byKind, Map<String, long[]> byFolder, long[] count, AtomicBoolean cancel, Events progress, long[] lastTold, int depth) {
        if (depth > 24 || (cancel != null && cancel.get())) return; File[] k = d.listFiles(); if (k == null) return;
        for (File c : k) {
            if (cancel != null && cancel.get()) return;
            if (c.isDirectory()) { if (c.getName().equals("Android") && depth == 0) continue; walkAnalyze(root, c, all, byKind, byFolder, count, cancel, progress, lastTold, depth + 1); continue; }
            long sz = c.length(); all.add(new Seen(c, sz)); count[0]++;
            String kind = kindOf(c.getName()); long[] kk = byKind.computeIfAbsent(kind, x -> new long[2]); kk[0] += sz; kk[1]++;
            // (A file counts for its own folder and the ones above it, so a big folder shows whole.)
            File f = c.getParentFile(); int up = 0; while (f != null && up < 3 && (f.getAbsolutePath().equals(root.getAbsolutePath()) || f.getAbsolutePath().startsWith(root.getAbsolutePath() + "/"))) { long[] ff = byFolder.computeIfAbsent(f.getAbsolutePath(), x -> new long[2]); ff[0] += sz; ff[1]++; if (f.getAbsolutePath().equals(root.getAbsolutePath())) break; f = f.getParentFile(); up++; }
            long now = System.currentTimeMillis(); if (progress != null && now - lastTold[0] > 300) { lastTold[0] = now; try { JSONObject o = new JSONObject(); o.put("id", "analyze"); o.put("status", "progress"); o.put("files", count[0]); o.put("name", c.getName()); progress.on(o); } catch (Exception ignored) {} }
        }
    }
    private static String quickHash(File f) {
        try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(f, "r")) {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-1"); byte[] b = new byte[64 << 10]; int n = r.read(b); if (n > 0) md.update(b, 0, n);
            long len = r.length(); if (len > (128 << 10)) { r.seek(len - (64 << 10)); n = r.read(b); if (n > 0) md.update(b, 0, n); r.seek(len / 2); n = r.read(b); if (n > 0) md.update(b, 0, n); }
            StringBuilder sb = new StringBuilder(); for (byte x : md.digest()) sb.append(String.format("%02x", x)); return sb.toString();
        } catch (Exception e) { return null; }
    }

    /* ---------- small things ---------- */
    static JSONObject mkdir(File d) throws Exception { JSONObject o = new JSONObject(); o.put("ok", d.isDirectory() || d.mkdirs()); o.put("path", d.getAbsolutePath()); return o; }
    static JSONObject rename(File f, String name) throws Exception { return KtFileJobs.rename(f, name); }
    /** A folder's files that match `q` (their names, the folders below walked), up to a few hundred. */
    static JSONArray search(File dir, String q, boolean hidden, AtomicBoolean cancel) throws Exception {
        JSONArray out = new JSONArray(); String needle = q.toLowerCase(Locale.ROOT); walkSearch(dir, needle, hidden, out, cancel, 0); return out;
    }
    private static void walkSearch(File d, String q, boolean hidden, JSONArray out, AtomicBoolean cancel, int depth) throws Exception {
        if (depth > 12 || out.length() >= 400 || (cancel != null && cancel.get())) return;
        File[] k = d.listFiles(); if (k == null) return;
        for (File c : k) {
            if (!hidden && c.getName().startsWith(".")) continue;
            if (c.getName().toLowerCase(Locale.ROOT).contains(q)) { JSONObject o = new JSONObject(); o.put("name", c.getName()); o.put("path", c.getAbsolutePath()); o.put("dir", c.isDirectory()); o.put("size", c.isFile() ? c.length() : 0); o.put("mtime", c.lastModified()); if (c.isFile()) o.put("ext", extOf(c.getName())); out.put(o); if (out.length() >= 400) return; }
            if (c.isDirectory() && !c.getName().equals("Android")) walkSearch(c, q, hidden, out, cancel, depth + 1);
        }
    }
    /** A file read as text (its first part), for a quick look. */
    static String head(File f, int max) throws IOException { try (InputStream in = new FileInputStream(f)) { byte[] b = new byte[Math.min(max, (int) Math.min(Integer.MAX_VALUE, f.length()))]; int got = 0, n; while (got < b.length && (n = in.read(b, got, b.length - got)) > 0) got += n; return new String(b, 0, got, java.nio.charset.StandardCharsets.UTF_8); } }
    /** Shared content (content:// from another app) saved into `dir` under `name`; the file written. */
    static File saveShared(Context ctx, android.net.Uri u, File dir, String name) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("cannot make " + dir.getName());
        File to = new File(dir, name.replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f]+", " ").trim()); if (to.exists()) to = keepBoth(to);
        try (InputStream in = ctx.getContentResolver().openInputStream(u); OutputStream out = new FileOutputStream(to)) { if (in == null) throw new IOException("cannot read"); byte[] b = new byte[1 << 18]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); }
        return to;
    }
    static Map<String, Object> nameAndSize(Context ctx, android.net.Uri u) {
        Map<String, Object> m = new LinkedHashMap<>(); String name = null; long size = -1;
        try (android.database.Cursor c = ctx.getContentResolver().query(u, null, null, null, null)) { if (c != null && c.moveToFirst()) { int ni = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME), si = c.getColumnIndex(android.provider.OpenableColumns.SIZE); if (ni >= 0) name = c.getString(ni); if (si >= 0 && !c.isNull(si)) size = c.getLong(si); } } catch (Exception ignored) {}
        if (name == null) name = u.getLastPathSegment() == null ? "file" : u.getLastPathSegment();
        m.put("name", name); m.put("size", size); m.put("mime", ctx.getContentResolver().getType(u)); return m;
    }
}
