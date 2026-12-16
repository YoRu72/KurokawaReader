package app.kurokawa.tools;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Installing apps: a plain APK, or a split bundle (.apks, .xapk, .apkm — a zip of a base APK and its splits)
 * streamed straight out of the bundle into the system's installer session, HatchZip-minded: nothing is extracted
 * first, so it needs no room for a second copy. What the app is (name, icon, package, version, the version
 * installed now) is read before anything is asked; the install reports its progress and its result.
 */
final class KtApk {
    interface Events { void on(JSONObject ev); }
    static final String ACTION = "app.kurokawa.tools.INSTALL_RESULT";

    static boolean isBundle(File f) { String n = f.getName().toLowerCase(Locale.ROOT); return n.endsWith(".apks") || n.endsWith(".xapk") || n.endsWith(".apkm"); }
    /** Any other archive (ZIP, 7z, RAR, tar): the app is found inside it and streamed out of it. */
    static boolean isContainer(File f) { return !f.getName().toLowerCase(Locale.ROOT).endsWith(".apk") && !isBundle(f); }
    static boolean zipHasApk(File f) { try (ZipFile z = new ZipFile(f)) { Enumeration<? extends ZipEntry> e = z.entries(); while (e.hasMoreElements()) if (e.nextElement().getName().toLowerCase(Locale.ROOT).endsWith(".apk")) return true; } catch (Exception ignored) {} return false; }

    /** The APKs of a bundle to install: the base, the feature splits, and the configuration splits that fit this
     *  device's processor (all densities and languages are kept: the system takes what it needs). */
    static List<ZipEntry> chosen(ZipFile z) {
        List<ZipEntry> all = new ArrayList<>(); Enumeration<? extends ZipEntry> e = z.entries();
        while (e.hasMoreElements()) { ZipEntry x = e.nextElement(); String n = x.getName(); if (!x.isDirectory() && n.toLowerCase(Locale.ROOT).endsWith(".apk") && !n.contains("/")) all.add(x); }
        if (all.isEmpty()) { e = z.entries(); while (e.hasMoreElements()) { ZipEntry x = e.nextElement(); if (!x.isDirectory() && x.getName().toLowerCase(Locale.ROOT).endsWith(".apk")) all.add(x); } }
        // A bundle may carry its native code for several processors: only the best one for this device is taken.
        String best = null; for (String a : Build.SUPPORTED_ABIS) { String k = a.replace('-', '_').toLowerCase(Locale.ROOT); if (hasAbi(all, k)) { best = k; break; } }
        List<ZipEntry> out = new ArrayList<>();
        for (ZipEntry x : all) { String abi = abiOf(x.getName()); if (abi != null && best != null && !abi.equals(best)) continue; out.add(x); }
        return out;
    }
    static final String[] ABIS = { "arm64_v8a", "armeabi_v7a", "x86_64", "x86", "armeabi", "mips64", "mips" };
    static String abiOf(String name) { String n = name.toLowerCase(Locale.ROOT); for (String k : ABIS) if (n.contains("." + k + ".") || n.endsWith("_" + k + ".apk") || n.endsWith("-" + k + ".apk")) return k; return null; }
    static boolean hasAbi(List<ZipEntry> all, String abi) { for (ZipEntry x : all) if (abi.equals(abiOf(x.getName()))) return true; return false; }
    static ZipEntry baseOf(ZipFile z, List<ZipEntry> apks) { for (ZipEntry x : apks) { String n = x.getName().toLowerCase(Locale.ROOT); if (n.equals("base.apk") || n.endsWith("/base.apk")) return x; } ZipEntry big = null; for (ZipEntry x : apks) if (!x.getName().toLowerCase(Locale.ROOT).startsWith("split") && (big == null || x.getSize() > big.getSize())) big = x; return big != null ? big : apks.isEmpty() ? null : apks.get(0); }

    /** What the file installs: name, package, version, icon (PNG, base64), the version installed now. */
    static JSONObject info(Context ctx, File f) throws Exception { return info(ctx, f, null, null); }
    static JSONObject info(Context ctx, File f, String password, String select) throws Exception {
        PackageManager pm = ctx.getPackageManager(); File apk = f; File tmp = null; JSONObject o = new JSONObject(); int splits = 0; long size = f.length();
        // (HatchZip's way: the base APK is never copied out whole to learn what it is — only its manifest, its
        // resources and its signature are, a few MB at most; the full copy is made only when it is needed and the
        // phone has room to spare.)
        final Slim sl = new Slim(); java.util.concurrent.Callable<File> fullBase = null;
        if (isContainer(f)) {
            // (An app inside an archive: what the archive offers listed, one chosen — asked when there are several —,
            // its base APK read out to learn what it is; the parts to install handed back for the install.)
            List<KtApkPlan.Entry> all = list(f, password); List<KtApkPlan.App> apps = KtApkPlan.apps(all);
            if (apps.isEmpty()) throw new Exception("noApkInside");
            KtApkPlan.App app = null; for (KtApkPlan.App a : apps) if (a.select.equals(select)) app = a;
            if (app == null && apps.size() > 1) { JSONArray ch = new JSONArray(); for (KtApkPlan.App a : apps) { JSONObject c = new JSONObject(); c.put("select", a.select); c.put("label", a.label); c.put("size", a.size); ch.put(c); } o.put("choose", ch); return o; }
            if (app == null) app = apps.get(0);
            List<KtApkPlan.Entry> parts; String inner = null;
            if (app.select.startsWith("bundle:")) { inner = app.select.substring(7); parts = KtApkPlan.parts(KtApkPlan.apksOf(listInner(f, password, inner), "bundle:"), Build.SUPPORTED_ABIS); }
            else parts = KtApkPlan.parts(KtApkPlan.apksOf(all, app.select), Build.SUPPORTED_ABIS);
            KtApkPlan.Entry base = KtApkPlan.base(parts); if (base == null) throw new Exception("noApkInside");
            tmp = new File(ctx.getCacheDir(), "kt-base-" + System.nanoTime() + ".apk");
            final File out = tmp; final String want = base.path; final String in2 = inner;
            KtArchive.walk(f, password, (name, sz, in) -> {
                if (in2 == null) { if (!name.equals(want)) return true; trySlim(in, out, sl); return false; }
                if (!name.equals(in2)) return true;
                java.util.zip.ZipInputStream z = new java.util.zip.ZipInputStream(in); ZipEntry e;
                while ((e = z.getNextEntry()) != null) if (e.getName().equals(want)) { trySlim(z, out, sl); break; }
                return false;
            });
            final File fin = f; final String pw2 = password;
            fullBase = () -> { File full = new File(ctx.getCacheDir(), "kt-full-" + System.nanoTime() + ".apk"); KtArchive.walk(fin, pw2, (name, sz, in) -> {
                if (in2 == null) { if (!name.equals(want)) return true; try (OutputStream os = new FileOutputStream(full)) { copy(in, os, null); } return false; }
                if (!name.equals(in2)) return true; java.util.zip.ZipInputStream z = new java.util.zip.ZipInputStream(in); ZipEntry e;
                while ((e = z.getNextEntry()) != null) if (e.getName().equals(want)) { try (OutputStream os = new FileOutputStream(full)) { copy(z, os, null); } break; }
                return false; }); return full; };
            sl.full = Math.max(0, base.size);
            apk = tmp; long s = 0; JSONArray pa = new JSONArray(); for (KtApkPlan.Entry e : parts) { s += Math.max(0, e.size); pa.put(e.path); } size = s; splits = parts.size() > 1 ? parts.size() : 0;
            o.put("select", app.select); o.put("parts", pa); o.put("container", true);
            { JSONArray all2 = new JSONArray(); for (KtApkPlan.Entry e : parts) { JSONObject x = new JSONObject(); x.put("name", e.path); x.put("size", e.size); x.put("kind", KtApkPlan.kindOf(e.path)); x.put("optional", KtApkPlan.optional(e.path)); all2.put(x); } o.put("partsAll", all2); }
        } else if (isBundle(f)) {
            try (ZipFile z = new ZipFile(f)) {
                List<ZipEntry> apks = chosen(z); splits = apks.size(); ZipEntry base = baseOf(z, apks); if (base == null) throw new Exception("noApkInside");
                tmp = new File(ctx.getCacheDir(), "kt-base-" + System.nanoTime() + ".apk");
                try (InputStream in = z.getInputStream(base)) { trySlim(in, tmp, sl); }
                final ZipEntry b0 = base; fullBase = () -> { File full = new File(ctx.getCacheDir(), "kt-full-" + System.nanoTime() + ".apk"); try (ZipFile z2 = new ZipFile(f); InputStream in = z2.getInputStream(b0); OutputStream os = new FileOutputStream(full)) { copy(in, os, null); } return full; }; sl.full = base.getSize();
                apk = tmp; long s = 0; for (ZipEntry x : apks) s += Math.max(0, x.getSize()); size = s;
                ZipEntry man = z.getEntry("manifest.json"); if (man != null) { try (InputStream in = z.getInputStream(man)) { JSONObject m = new JSONObject(new String(readAll(in), "UTF-8")); if (m.has("expansions") || m.has("obb")) o.put("obb", true); } catch (Exception ignored) {} }
                // (Every part, for choosing: languages and densities may be left out; the chosen ones ticked.)
                JSONArray pa = new JSONArray(); for (ZipEntry x : apks) pa.put(x.getName()); o.put("parts", pa); o.put("partsAll", partsJson(apks));
                int obb = 0; Enumeration<? extends ZipEntry> en = z.entries(); while (en.hasMoreElements()) { ZipEntry x = en.nextElement(); if (!x.isDirectory() && x.getName().toLowerCase(Locale.ROOT).endsWith(".obb")) obb++; } if (obb > 0) { o.put("obb", true); o.put("obbFiles", obb); }
            }
        } else {
            // (A plain APK, read the HatchZip way too — never handed whole to Android's parser where it lies: Android maps
            // the file into memory, and a file on shared storage (one picked in the app) can fail under the map on some
            // phones, which kills the app (SIGBUS). Only its manifest and resources are read out; its signers are read
            // from its signing block where it is.)
            tmp = new File(ctx.getCacheDir(), "kt-base-" + System.nanoTime() + ".apk");
            try { slimFile(f, tmp, sl); } catch (Exception e) { sl.used = false; tmp.delete(); }
            if (sl.used) { try { for (String c : blockCerts(f)) if (!sl.certs.contains(c)) sl.certs.add(c); } catch (Exception ignored) {} apk = tmp; }
            else { tmp = null; apk = f; sl.failed = false; }
        }
        try {
            int flags = PackageManager.GET_PERMISSIONS | (Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES);
            // (The slim copy could not be made — an APK this reader cannot stream —: the whole base, as before.)
            if (sl.failed && fullBase != null) { if (tmp != null) tmp.delete(); tmp = fullBase.call(); apk = tmp; sl.used = false; }
            PackageInfo p = pm.getPackageArchiveInfo(apk.getPath(), sl.used ? PackageManager.GET_PERMISSIONS : flags); if (p == null) p = pm.getPackageArchiveInfo(apk.getPath(), 0);
            // (The slim copy not understood by this Android, or a signature only the whole file carries: the whole base
            // read after all — when there is room for it.)
            File full = null; long free = 0; try { free = ctx.getCacheDir().getUsableSpace(); } catch (Exception ignored) {}
            if (sl.used && fullBase != null && (p == null || sl.certs.isEmpty()) && free > sl.full * 2 + (256L << 20)) { try { full = fullBase.call(); PackageInfo q = pm.getPackageArchiveInfo(full.getPath(), flags); if (q != null) { if (p == null) p = q; else { p.signatures = q.signatures; if (Build.VERSION.SDK_INT >= 28) p.signingInfo = q.signingInfo; } } } catch (Exception ignored) {} }
            try { if (p == null) throw new Exception("notAnApk");
            details(ctx, pm, p, full != null ? full : apk, o, sl);
            ApplicationInfo ai = p.applicationInfo; if (ai != null) { ai.sourceDir = apk.getPath(); ai.publicSourceDir = apk.getPath(); }
            o.put("package", p.packageName); o.put("version", p.versionName == null ? "" : p.versionName); o.put("versionCode", Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode);
            if (ai != null) { o.put("label", String.valueOf(ai.loadLabel(pm))); if (Build.VERSION.SDK_INT >= 24) o.put("minSdk", ai.minSdkVersion); try { o.put("icon", png(ai.loadIcon(pm))); } catch (Exception ignored) {} }
            try { PackageInfo cur = pm.getPackageInfo(p.packageName, 0); long cv = Build.VERSION.SDK_INT >= 28 ? cur.getLongVersionCode() : cur.versionCode; long nv = o.getLong("versionCode"); o.put("installed", cur.versionName == null ? "" : cur.versionName); o.put("change", nv > cv ? "upgrade" : nv == cv ? "same" : "downgrade"); }
            catch (PackageManager.NameNotFoundException e) { o.put("change", "new"); }
            o.put("splits", splits); o.put("size", size); o.put("bundle", splits > 0);
            try { o.put("free", android.os.Environment.getDataDirectory().getUsableSpace()); } catch (Exception ignored) {} o.put("supported", !o.has("minSdk") || o.getInt("minSdk") <= Build.VERSION.SDK_INT);
            return o;
            } finally { if (full != null) full.delete(); }
        } finally { if (tmp != null) tmp.delete(); }
    }
    /** The rest of what is shown before installing: target and minimum Android, the processors its code is
     *  built for (and whether this phone's is among them), what it asks to access (the risky ones marked), and
     *  who signed it — compared with the copy installed now, whose signer must be the same for an update. */
    static void details(Context ctx, PackageManager pm, PackageInfo p, File apk, JSONObject o) { details(ctx, pm, p, apk, o, new Slim()); }
    static void details(Context ctx, PackageManager pm, PackageInfo p, File apk, JSONObject o, Slim sl) {
        try {
            if (p.applicationInfo != null) o.put("targetSdk", p.applicationInfo.targetSdkVersion);
            // Processors: the lib/<abi>/ folders of the base (a bundle's code splits are judged by their names).
            java.util.Set<String> abis = new java.util.TreeSet<>(sl.abis);
            try (ZipFile z = new ZipFile(apk)) { Enumeration<? extends ZipEntry> e = z.entries(); while (e.hasMoreElements()) { String n = e.nextElement().getName(); if (n.startsWith("lib/") && n.indexOf('/', 4) > 4) abis.add(n.substring(4, n.indexOf('/', 4))); } } catch (Exception ignored) {}
            if (o.has("partsAll")) { JSONArray pa = o.getJSONArray("partsAll"); for (int i = 0; i < pa.length(); i++) { String a = KtApkPlan.abiOf(pa.getJSONObject(i).getString("name")); if (a != null) abis.add(a.replace('_', '-')); } }
            JSONArray ab = new JSONArray(); for (String a : abis) ab.put(a); o.put("abis", ab);
            boolean fits = abis.isEmpty(); for (String a : Build.SUPPORTED_ABIS) if (abis.contains(a)) fits = true; o.put("abiFits", fits);
            JSONArray dev = new JSONArray(); for (String a : Build.SUPPORTED_ABIS) dev.put(a); o.put("deviceAbis", dev);
            // Permissions.
            JSONArray perms = new JSONArray(); int risky = 0;
            if (p.requestedPermissions != null) for (String name : p.requestedPermissions) {
                boolean danger = false; String label = null;
                try { android.content.pm.PermissionInfo pi = pm.getPermissionInfo(name, 0); int prot = Build.VERSION.SDK_INT >= 28 ? pi.getProtection() : (pi.protectionLevel & android.content.pm.PermissionInfo.PROTECTION_MASK_BASE); danger = prot == android.content.pm.PermissionInfo.PROTECTION_DANGEROUS; CharSequence l = pi.loadLabel(pm); if (l != null && !l.toString().equals(name)) label = l.toString(); } catch (Exception ignored) {}
                if (danger) risky++; JSONObject x = new JSONObject(); x.put("name", name); x.put("danger", danger); if (label != null) x.put("label", label); perms.put(x);
                if (perms.length() >= 120) break;
            }
            o.put("permissions", perms); o.put("riskyPermissions", risky);
            // Signers.
            java.util.List<String> mine = signers(p); if (mine.isEmpty()) mine = sl.certs;
            if (!mine.isEmpty()) o.put("signer", mine.get(0));
            try {
                int f2 = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
                PackageInfo cur = pm.getPackageInfo(p.packageName, f2); java.util.List<String> theirs = signers(cur);
                boolean same = mine.isEmpty() || theirs.isEmpty(); for (String x : mine) if (theirs.contains(x)) same = true;
                o.put("sameSigner", same); if (!same && !theirs.isEmpty()) o.put("installedSigner", theirs.get(0));
            } catch (PackageManager.NameNotFoundException ignored) {}
        } catch (Exception ignored) {}
    }
    /** Every certificate an app was signed with (its rotation history too), as SHA-256 fingerprints. */
    @SuppressWarnings("deprecation")
    static java.util.List<String> signers(PackageInfo p) {
        java.util.List<String> out = new ArrayList<>(); android.content.pm.Signature[] sig = null;
        if (Build.VERSION.SDK_INT >= 28 && p.signingInfo != null) sig = p.signingInfo.hasMultipleSigners() ? p.signingInfo.getApkContentsSigners() : p.signingInfo.getSigningCertificateHistory();
        if (sig == null) sig = p.signatures;
        if (sig != null) for (android.content.pm.Signature s : sig) { try { java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256"); StringBuilder b = new StringBuilder(); for (byte x : md.digest(s.toByteArray())) b.append(String.format("%02X", x)); out.add(b.toString()); } catch (Exception ignored) {} }
        return out;
    }
    static JSONArray partsJson(List<ZipEntry> apks) throws Exception { JSONArray a = new JSONArray(); for (ZipEntry x : apks) { JSONObject o = new JSONObject(); o.put("name", x.getName()); o.put("size", Math.max(0, x.getSize())); o.put("kind", KtApkPlan.kindOf(x.getName())); o.put("optional", KtApkPlan.optional(x.getName())); a.put(o); } return a; }
    /** A bundle's game data (Android/obb/<package>/…): put where the game reads it — straight into Android/obb when
     *  the system allows it, else into Download/obb/<package> to be moved there by hand. */
    static JSONObject copyObb(Context ctx, File f, String pkg) throws Exception {
        JSONObject r = new JSONObject(); int n = 0; File root = android.os.Environment.getExternalStorageDirectory();
        File direct = new File(root, "Android/obb/" + pkg); File fallback = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "obb/" + pkg);
        boolean useDirect = (direct.isDirectory() || direct.mkdirs()) && direct.canWrite(); File to = useDirect ? direct : fallback; to.mkdirs();
        try (ZipFile z = new ZipFile(f)) { Enumeration<? extends ZipEntry> e = z.entries(); while (e.hasMoreElements()) { ZipEntry x = e.nextElement(); String nm = x.getName(); if (x.isDirectory() || !nm.toLowerCase(Locale.ROOT).endsWith(".obb")) continue; File out = new File(to, nm.replaceAll(".*/", "")); try (InputStream in = z.getInputStream(x); OutputStream os = new FileOutputStream(out)) { copy(in, os, null); } n++; } }
        r.put("copied", n); r.put("to", to.getAbsolutePath()); r.put("direct", useDirect); return r;
    }

    static String png(Drawable d) { Bitmap b; if (d instanceof BitmapDrawable && ((BitmapDrawable) d).getBitmap() != null) b = ((BitmapDrawable) d).getBitmap(); else { int w = Math.max(1, Math.min(192, d.getIntrinsicWidth() > 0 ? d.getIntrinsicWidth() : 144)), h = Math.max(1, Math.min(192, d.getIntrinsicHeight() > 0 ? d.getIntrinsicHeight() : 144)); b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); Canvas c = new Canvas(b); d.setBounds(0, 0, w, h); d.draw(c); } ByteArrayOutputStream o = new ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.PNG, 100, o); return "data:image/png;base64," + Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP); }

    /** One install session: the APK (or every chosen split of a bundle) written into it with progress, then
     *  committed; the system's answer comes back through the result receiver. */
    static void install(Context ctx, String id, File f, boolean deleteAfter, Events ev) throws Exception { install(ctx, id, f, deleteAfter, null, null, null, ev); }
    static void install(Context ctx, String id, File f, boolean deleteAfter, String password, String select, JSONArray partList, Events ev) throws Exception {
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int sid = pi.createSession(params); PackageInstaller.Session s = pi.openSession(sid);
        try {
            if (isContainer(f)) {
                // (Straight out of the archive into the session — out of a bundle inside it too —, nothing extracted.)
                if (select == null || partList == null) { JSONObject plan = info(ctx, f, password, select); if (plan.has("choose")) throw new Exception("chooseApp"); select = plan.getString("select"); partList = plan.getJSONArray("parts"); }
                final java.util.Set<String> want = new java.util.HashSet<>(); for (int k = 0; k < partList.length(); k++) want.add(partList.getString(k));
                List<KtApkPlan.Entry> listed = select.startsWith("bundle:") ? listInner(f, password, select.substring(7)) : list(f, password);
                long total = 0; for (KtApkPlan.Entry e : listed) if (want.contains(e.path)) total += Math.max(0, e.size);
                final long T = total; final long[] done = { 0 }; final String inner = select.startsWith("bundle:") ? select.substring(7) : null; final int[] wrote = { 0 };
                KtArchive.walk(f, password, (name, sz, in) -> {
                    if (inner == null) { if (!want.contains(name)) return true; write(s, name, sz, in, ev, id, done, T); wrote[0]++; return wrote[0] < want.size(); }
                    if (!name.equals(inner)) return true;
                    java.util.zip.ZipInputStream z = new java.util.zip.ZipInputStream(in); ZipEntry e;
                    while ((e = z.getNextEntry()) != null) if (want.contains(e.getName())) { write(s, e.getName(), e.getSize(), z, ev, id, done, T); wrote[0]++; }
                    return false;
                });
                if (wrote[0] < want.size()) throw new Exception("missingParts " + wrote[0] + "/" + want.size());
            } else if (isBundle(f)) {
                try (ZipFile z = new ZipFile(f)) {
                    List<ZipEntry> apks = chosen(z);
                    // (Parts chosen in the sheet — languages or densities left out — when it gave them.)
                    if (partList != null && partList.length() > 0) { java.util.Set<String> want = new java.util.HashSet<>(); for (int k = 0; k < partList.length(); k++) want.add(partList.getString(k)); List<ZipEntry> keep = new ArrayList<>(); Enumeration<? extends ZipEntry> en = z.entries(); while (en.hasMoreElements()) { ZipEntry x = en.nextElement(); if (want.contains(x.getName())) keep.add(x); } if (!keep.isEmpty()) apks = keep; }
                    long total = 0; for (ZipEntry x : apks) total += Math.max(0, x.getSize()); final long[] done = { 0 }; final long T = total;
                    for (ZipEntry x : apks) { String name = x.getName().replaceAll(".*/", ""); try (InputStream in = z.getInputStream(x); OutputStream os = s.openWrite(name, 0, x.getSize() > 0 ? x.getSize() : -1)) { copy(in, os, (k) -> { done[0] += k; progress(ev, id, done[0], T); }); s.fsync(os); } }
                }
            } else {
                try (InputStream in = new FileInputStream(f); OutputStream os = s.openWrite("base.apk", 0, f.length())) { final long[] done = { 0 }; copy(in, os, (k) -> { done[0] += k; progress(ev, id, done[0], f.length()); }); s.fsync(os); }
            }
            register(ctx, ev, id, f, deleteAfter);
            Intent cb = new Intent(ACTION).setPackage(ctx.getPackageName()).putExtra("kt.id", id);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            // (Android's own progress once it has the app — checking and preparing it, which takes a while for a big
            // one —: shown as a percentage, not a still bar.)
            try {
                final PackageInstaller pi2 = pi; final android.os.Handler hd = new android.os.Handler(android.os.Looper.getMainLooper());
                pi2.registerSessionCallback(new PackageInstaller.SessionCallback() {
                    int last = -1;
                    @Override public void onCreated(int i) {} @Override public void onBadgingChanged(int i) {} @Override public void onActiveChanged(int i, boolean a) {}
                    @Override public void onProgressChanged(int i, float pr) { if (i != sid) return; int pc = Math.round(pr * 100); if (pc == last) return; last = pc; try { JSONObject o = new JSONObject(); o.put("id", id); o.put("status", "installing"); o.put("done", pc); o.put("total", 100); ev.on(o); } catch (Exception ignored) {} }
                    @Override public void onFinished(int i, boolean ok) { if (i == sid) try { pi2.unregisterSessionCallback(this); } catch (Exception ignored) {} }
                }, hd);
            } catch (Exception ignored) {}
            s.commit(PendingIntent.getBroadcast(ctx, sid, cb, flags).getIntentSender());
            JSONObject o = new JSONObject(); o.put("id", id); o.put("status", "committed"); ev.on(o);
        } catch (Exception e) { s.abandon(); throw e; }
        finally { s.close(); }
    }
    /** The archive's files (names and sizes; nothing read). */
    static List<KtApkPlan.Entry> list(File f, String password) throws Exception { List<KtApkPlan.Entry> out = new ArrayList<>(); KtArchive.walk(f, password, (n, sz, in) -> { out.add(new KtApkPlan.Entry(n, sz)); return true; }); return out; }
    /** A bundle's files, inside an archive (read through once: a zip read as a stream tells sizes as it goes). */
    static List<KtApkPlan.Entry> listInner(File f, String password, String inner) throws Exception {
        List<KtApkPlan.Entry> out = new ArrayList<>(); byte[] skip = new byte[1 << 16];
        KtArchive.walk(f, password, (n, sz, in) -> {
            if (!n.equals(inner)) return true;
            java.util.zip.ZipInputStream z = new java.util.zip.ZipInputStream(in); ZipEntry e;
            while ((e = z.getNextEntry()) != null) { if (e.isDirectory()) continue; long size = e.getSize(); if (size < 0) { size = 0; int r; while ((r = z.read(skip)) > 0) size += r; } out.add(new KtApkPlan.Entry(e.getName(), size)); }
            return false;
        });
        return out;
    }
    /** One APK into the session, under its own file name (sizes unknown are given as -1, which the session allows). */
    static void write(PackageInstaller.Session s, String path, long size, InputStream in, Events ev, String id, long[] done, long total) throws Exception {
        String name = path.replaceAll(".*/", ""); if (!name.toLowerCase(Locale.ROOT).endsWith(".apk")) name = name + ".apk";
        try (OutputStream os = s.openWrite(name, 0, size > 0 ? size : -1)) { copy(in, os, (k) -> { done[0] += k; progress(ev, id, done[0], Math.max(total, done[0])); }); s.fsync(os); }
    }
    /** What the slim copy of a base APK learned on the way: its processors, its v1 signers, its size. */
    static final class Slim { final java.util.Set<String> abis = new java.util.TreeSet<>(); final java.util.List<String> certs = new ArrayList<>(); boolean used, failed; long full; }
    /** A base APK, read as it streams by, kept as a small APK of only what tells what it is: the manifest, the
     *  resources table (stored, as Android wants it) and the resources (no code, native libraries or assets); its
     *  processors and v1 signing certificates noted on the way. */
    static void trySlim(InputStream in, File out, Slim sl) { try { slim(in, out, sl); } catch (Exception e) { sl.failed = true; sl.used = false; out.delete(); } }
    static void slim(InputStream apkStream, File out, Slim sl) throws Exception {
        sl.used = true;
        java.util.zip.ZipInputStream z = new java.util.zip.ZipInputStream(new java.io.BufferedInputStream(apkStream, 1 << 16)); ZipEntry e;
        try (java.util.zip.ZipOutputStream zo = new java.util.zip.ZipOutputStream(new java.io.BufferedOutputStream(new FileOutputStream(out), 1 << 16))) {
            while ((e = z.getNextEntry()) != null) {
                String n = e.getName(); if (e.isDirectory()) continue;
                if (n.startsWith("lib/") && n.indexOf('/', 4) > 4) { sl.abis.add(n.substring(4, n.indexOf('/', 4))); continue; }
                boolean sig = n.startsWith("META-INF/") && n.matches("(?i)META-INF/[^/]+\\.(RSA|DSA|EC)");
                if (sig) { try { for (java.security.cert.Certificate c : java.security.cert.CertificateFactory.getInstance("X.509").generateCertificates(new java.io.ByteArrayInputStream(readAll(z)))) { java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256"); StringBuilder b = new StringBuilder(); for (byte x : md.digest(c.getEncoded())) b.append(String.format("%02X", x)); if (!sl.certs.contains(b.toString())) sl.certs.add(b.toString()); } } catch (Exception ignored) {} continue; }
                boolean keep = n.equals("AndroidManifest.xml") || n.equals("resources.arsc") || (n.startsWith("res/") && !n.startsWith("res/raw/"));
                if (!keep) continue;
                byte[] data = readAll(z); ZipEntry o2 = new ZipEntry(n);
                if (n.equals("resources.arsc")) { java.util.zip.CRC32 crc = new java.util.zip.CRC32(); crc.update(data); o2.setMethod(ZipEntry.STORED); o2.setSize(data.length); o2.setCompressedSize(data.length); o2.setCrc(crc.getValue()); }
                zo.putNextEntry(o2); zo.write(data); zo.closeEntry();
            }
        }
    }
    /** A plain APK's slim copy, its entries read where they lie (by seeking: only the manifest, the resources table
     *  and the resources, never the code, libraries or assets — a 1 GB game is read in a second, nothing else copied). */
    static void slimFile(File f, File out, Slim sl) throws Exception {
        sl.used = true;
        try (ZipFile z = new ZipFile(f); java.util.zip.ZipOutputStream zo = new java.util.zip.ZipOutputStream(new java.io.BufferedOutputStream(new FileOutputStream(out), 1 << 16))) {
            Enumeration<? extends ZipEntry> en = z.entries(); boolean manifest = false;
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement(); String n = e.getName(); if (e.isDirectory()) continue;
                if (n.startsWith("lib/") && n.indexOf('/', 4) > 4) { sl.abis.add(n.substring(4, n.indexOf('/', 4))); continue; }
                if (n.startsWith("META-INF/") && n.matches("(?i)META-INF/[^/]+\\.(RSA|DSA|EC)")) { try (InputStream in = z.getInputStream(e)) { for (java.security.cert.Certificate c : java.security.cert.CertificateFactory.getInstance("X.509").generateCertificates(new java.io.ByteArrayInputStream(readAll(in)))) { java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256"); StringBuilder b = new StringBuilder(); for (byte x : md.digest(c.getEncoded())) b.append(String.format("%02X", x)); if (!sl.certs.contains(b.toString())) sl.certs.add(b.toString()); } } catch (Exception ignored) {} continue; }
                boolean keep = n.equals("AndroidManifest.xml") || n.equals("resources.arsc") || (n.startsWith("res/") && !n.startsWith("res/raw/"));
                if (!keep) continue; if (n.equals("AndroidManifest.xml")) manifest = true;
                byte[] data; try (InputStream in = z.getInputStream(e)) { data = readAll(in); } ZipEntry o2 = new ZipEntry(n);
                if (n.equals("resources.arsc")) { java.util.zip.CRC32 crc = new java.util.zip.CRC32(); crc.update(data); o2.setMethod(ZipEntry.STORED); o2.setSize(data.length); o2.setCompressedSize(data.length); o2.setCrc(crc.getValue()); }
                zo.putNextEntry(o2); zo.write(data); zo.closeEntry();
            }
            if (!manifest) throw new Exception("notAnApk");
        }
    }
    /** The signers in an APK's v2/v3 signing block (the one apps signed for Android 7 and later carry, often alone),
     *  as SHA-256 fingerprints — read from the file by seeking, a few KB, without Android's parser. */
    static java.util.List<String> blockCerts(File f) throws Exception {
        java.util.List<String> out = new ArrayList<>();
        try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(f, "r")) {
            long len = r.length(); int tail = (int) Math.min(len, 65557); byte[] t = new byte[tail]; r.seek(len - tail); r.readFully(t);
            int eocd = -1; for (int i = tail - 22; i >= 0; i--) if (t[i] == 0x50 && t[i + 1] == 0x4b && t[i + 2] == 5 && t[i + 3] == 6) { eocd = i; break; }
            if (eocd < 0) return out;
            java.nio.ByteBuffer e = java.nio.ByteBuffer.wrap(t, eocd, 22).order(java.nio.ByteOrder.LITTLE_ENDIAN); long cd = e.getInt(eocd + 16) & 0xffffffffL;
            if (cd < 32) return out;
            byte[] foot = new byte[24]; r.seek(cd - 24); r.readFully(foot); java.nio.ByteBuffer fb = java.nio.ByteBuffer.wrap(foot).order(java.nio.ByteOrder.LITTLE_ENDIAN);
            long size = fb.getLong(0); if (!new String(foot, 8, 16, "US-ASCII").equals("APK Sig Block 42") || size < 24 || size > (32L << 20) || size + 8 > cd) return out;
            byte[] blk = new byte[(int) size - 24]; r.seek(cd - size); r.readFully(blk);
            java.nio.ByteBuffer b = java.nio.ByteBuffer.wrap(blk).order(java.nio.ByteOrder.LITTLE_ENDIAN);
            while (b.remaining() >= 12) {
                long pl = b.getLong(); if (pl < 4 || pl > b.remaining()) break; int id = b.getInt(); int end = b.position() + (int) pl - 4;
                if (id == 0x7109871a || id == 0xf05368c0 || id == 0x1b93ad61) {
                    java.nio.ByteBuffer v = slice(b, end); java.nio.ByteBuffer signers = lp(v);
                    while (signers.remaining() >= 4) { java.nio.ByteBuffer signer = lp(signers); java.nio.ByteBuffer sd = lp(signer); lp(sd); java.nio.ByteBuffer certs = lp(sd);
                        while (certs.remaining() >= 4) { java.nio.ByteBuffer c = lp(certs); byte[] der = new byte[c.remaining()]; c.get(der); java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256"); StringBuilder sb = new StringBuilder(); for (byte x : md.digest(der)) sb.append(String.format("%02X", x)); if (!out.contains(sb.toString())) out.add(sb.toString()); } }
                    if (!out.isEmpty()) return out;
                }
                b.position(end);
            }
        }
        return out;
    }
    private static java.nio.ByteBuffer slice(java.nio.ByteBuffer b, int end) { java.nio.ByteBuffer d = b.duplicate().order(java.nio.ByteOrder.LITTLE_ENDIAN); d.limit(end); return d.slice().order(java.nio.ByteOrder.LITTLE_ENDIAN); }
    /** A length-prefixed part (uint32, little-endian) taken from `b`. */
    private static java.nio.ByteBuffer lp(java.nio.ByteBuffer b) throws Exception { int n = b.getInt(); if (n < 0 || n > b.remaining()) throw new Exception("bad block"); java.nio.ByteBuffer d = slice(b, b.position() + n); b.position(b.position() + n); return d; }
    interface Tick { void on(int n); }
    static long lastTick = 0;
    static void progress(Events ev, String id, long done, long total) { long now = System.currentTimeMillis(); if (now - lastTick < 200 && done < total) return; lastTick = now; try { JSONObject o = new JSONObject(); o.put("id", id); o.put("status", "progress"); o.put("done", done); o.put("total", total); ev.on(o); } catch (Exception ignored) {} }
    static void copy(InputStream in, OutputStream os, Tick t) throws Exception { byte[] b = new byte[1 << 20]; int n; while ((n = in.read(b)) > 0) { os.write(b, 0, n); if (t != null) t.on(n); } }
    static byte[] readAll(InputStream in) throws Exception { ByteArrayOutputStream o = new ByteArrayOutputStream(); copy(in, o, null); return o.toByteArray(); }

    private static BroadcastReceiver receiver;
    /** Each install's own file and «delete after» and listener, by its id: two installs at once each get their own answer. */
    private static final class Waiting { final Events ev; final File f; final boolean deleteAfter; Waiting(Events ev, File f, boolean deleteAfter) { this.ev = ev; this.f = f; this.deleteAfter = deleteAfter; } }
    private static final java.util.Map<String, Waiting> waiting = new java.util.concurrent.ConcurrentHashMap<>();
    /** Android's confirm screens not shown yet: an app in the background may not open one (Android 10 and later), so
     *  they wait for the app's window to come back (MainActivity.onResume). */
    private static final java.util.Map<String, Intent> confirms = new java.util.concurrent.ConcurrentHashMap<>();
    static volatile boolean front = false;
    /** The app's window in front or not; back in front, a confirm screen that waited is opened from it. */
    static void front(android.app.Activity a, boolean on) {
        front = on; if (!on) return;
        for (String id : new ArrayList<>(confirms.keySet())) { Intent confirm = confirms.remove(id); if (confirm != null) try { a.startActivity(confirm); } catch (Exception e) { android.util.Log.w("KtApk", "confirm: " + e); } }
    }
    /** The system's answer: asked to confirm (its screen opened), installed, or failed with its reason. */
    static synchronized void register(Context ctx, Events ev, String id, File f, boolean deleteAfter) {
        waiting.put(id, new Waiting(ev, f, deleteAfter));
        if (receiver != null) return;
        receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE); String msg = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE); String rid = i.getStringExtra("kt.id");
                Waiting w = rid == null ? null : waiting.get(rid); if (w == null) return;
                try {
                    JSONObject o = new JSONObject(); o.put("id", rid);
                    if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) { Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT); if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); if (front) c.startActivity(confirm); else confirms.put(rid, confirm); } o.put("status", "confirm"); }
                    else if (st == PackageInstaller.STATUS_SUCCESS) { waiting.remove(rid); confirms.remove(rid); o.put("status", "success"); o.put("package", i.getStringExtra(PackageInstaller.EXTRA_PACKAGE_NAME)); if (w.deleteAfter) w.f.delete(); }
                    else { waiting.remove(rid); confirms.remove(rid); o.put("status", "failure"); o.put("code", st); o.put("message", msg == null ? "" : msg); }
                    w.ev.on(o);
                } catch (Exception ignored) {}
            }
        };
        IntentFilter filter = new IntentFilter(ACTION);
        if (Build.VERSION.SDK_INT >= 33) ctx.getApplicationContext().registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED); else ctx.getApplicationContext().registerReceiver(receiver, filter);
    }
}
