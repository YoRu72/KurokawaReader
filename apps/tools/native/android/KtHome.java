package app.kurokawa.tools;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** «Continue» outside the app: the home screen widget — what was left half-way, today's episodes, the running downloads
 *  with «Pause all» — and the shortcuts of the app's icon. The page sends what they show (src/home/push.ts), its words
 *  and colours with it, and it is kept here: the widget is drawn without the app running. The downloads come from the
 *  engine itself while it runs; with no engine there is no such row. */
public class KtHome extends AppWidgetProvider {
    private static final String PREFS = "kt.home", STATE = "state";
    private static final ExecutorService work = Executors.newSingleThreadExecutor();
    // (The downloads: drawn again at most every 5 s, or at once when they start, stop or pause. `ids`: how many widgets; −1 not counted yet.)
    private static volatile String dlKey = ""; private static volatile long dlAt = 0; private static volatile Dl dl = null; private static volatile int ids = -1;
    /** Narrower than this (dp), a row is its words alone: the picture would leave them no room. */
    private static final int WIDE = 230;
    private static final class Dl { int n, pct; boolean paused; String speed = ""; }

    static int count(Context c) { if (ids < 0) ids = manager(c) == null ? 0 : manager(c).getAppWidgetIds(new ComponentName(c, KtHome.class)).length; return ids; }
    private static AppWidgetManager manager(Context c) { try { return AppWidgetManager.getInstance(c); } catch (Throwable t) { return null; } }
    private static JSONObject state(Context c) { try { return new JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(STATE, "{}")); } catch (Exception e) { return new JSONObject(); } }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] some) { ids = -1; later(c); }
    @Override public void onDeleted(Context c, int[] some) { ids = -1; }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { later(c); }
    private static void later(Context c) { final Context a = c.getApplicationContext(); work.execute(() -> { try { draw(a); } catch (Throwable ignored) {} }); }

    /** What the page says: kept, its pictures fetched, the widget and the shortcuts made from it. */
    static void set(Context c, String json) {
        final Context a = c.getApplicationContext(); a.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(STATE, json).apply(); ids = -1;
        work.execute(() -> { try { JSONObject s = new JSONObject(json); pictures(a, s); if (count(a) > 0) draw(a); shortcuts(a, s); } catch (Throwable ignored) {} });
    }
    /** The launcher asked to put the widget on the home screen (Android 8 on; it asks the user). */
    static boolean pin(Context c) { AppWidgetManager m = manager(c); return Build.VERSION.SDK_INT >= 26 && m != null && m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(new ComponentName(c, KtHome.class), null, null); }
    static boolean canPin(Context c) { AppWidgetManager m = manager(c); return Build.VERSION.SDK_INT >= 26 && m != null && m.isRequestPinAppWidgetSupported(); }

    /** The engine's tasks, on each change (KtPlugin). */
    static void downloads(Context c, JSONArray tasks) {
        if (count(c) == 0) return;
        int run = 0, held = 0; long done = 0, total = 0, speed = 0;
        for (int i = 0; i < tasks.length(); i++) { JSONObject t = tasks.optJSONObject(i); if (t == null) continue; String st = t.optString("state"); boolean on = "downloading".equals(st) || "metadata".equals(st) || "checking".equals(st) || "queued".equals(st); if (!on && !"paused".equals(st)) continue; if (on) run++; else held++; done += t.optLong("done"); total += t.optLong("total"); speed += t.optLong("downSpeed"); }
        Dl d = null; if (run + held > 0) { d = new Dl(); d.n = run > 0 ? run : held; d.paused = run == 0; d.pct = total > 0 ? (int) Math.min(100, done * 100 / total) : 0; d.speed = speed > 0 ? KtService.human(speed) + "/s" : ""; }
        String key = d == null ? "" : d.n + "|" + d.paused; long now = System.currentTimeMillis(); if (key.equals(dlKey) && (d == null || d.paused || now - dlAt < 5000)) return; dlKey = key; dlAt = now; dl = d; later(c);
    }

    /** Rows that fit a widget `h` dp high: {continue rows, today's lines}. The downloads' row and one continue row come first. */
    static int[] plan(int h, int items, int today, boolean downloads) {
        int left = h - 28 - 24 - (downloads ? 52 : 0); int rows = items > 0 ? 1 : 0; left -= items > 0 ? 62 : 30; int days = 0;
        if (today > 0 && left >= 24 + 22) { left -= 24; while (days < today && days < 2 && left >= 22) { days++; left -= 22; } }
        while (rows < items && left >= 62) { rows++; left -= 62; }
        while (days > 0 && days < today && left >= 22) { days++; left -= 22; }
        return new int[] { rows, days };
    }
    private static int res(Context c, String kind, String name) { return c.getResources().getIdentifier(name, kind, c.getPackageName()); }
    private static int colour(JSONObject s, String k, int or) { try { return Color.parseColor(s.getJSONObject("colors").getString(k)); } catch (Exception e) { return or; } }
    private static String word(JSONObject s, String k) { JSONObject w = s.optJSONObject("words"); return w == null ? "" : w.optString(k); }
    private static PendingIntent open(Context c, String link) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP); if (link.startsWith("kurokawatools://")) i.setAction(Intent.ACTION_VIEW).setData(Uri.parse(link)); else i.setAction(Intent.ACTION_MAIN);
        return PendingIntent.getActivity(c, link.hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private static void draw(Context c) {
        AppWidgetManager m = manager(c); if (m == null) return; JSONObject s = state(c); JSONArray items = s.optJSONArray("items"), today = s.optJSONArray("today"); if (items == null) items = new JSONArray(); if (today == null) today = new JSONArray();
        Dl d = KtPlugin.engineIfAny() == null ? null : dl; int[] all = m.getAppWidgetIds(new ComponentName(c, KtHome.class)); ids = all.length;
        for (int id : all) {
            Bundle o = m.getAppWidgetOptions(id); boolean land = c.getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE; int h = o == null ? 0 : o.getInt(land ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT); if (h <= 0) h = 180;
            int w = o == null ? 0 : o.getInt(land ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
            m.updateAppWidget(id, views(c, s, items, today, d, plan(h, items.length(), today.length(), d != null), w <= 0 || w >= WIDE));
        }
    }
    private static RemoteViews views(Context c, JSONObject s, JSONArray items, JSONArray today, Dl d, int[] fit, boolean wide) {
        int fg = colour(s, "fg", 0xffe6e1e9), dim = colour(s, "dim", 0xffc9c4d0), accent = colour(s, "accent", 0xffcfbcff), bg = colour(s, "bg", 0xff211f26); int dir = s.has("rtl") ? (s.optBoolean("rtl") ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR) : c.getResources().getConfiguration().getLayoutDirection();
        RemoteViews v = new RemoteViews(c.getPackageName(), res(c, "layout", "kt_home")); int root = res(c, "id", "kh_root"), rows = res(c, "id", "kh_rows");
        v.setInt(root, "setLayoutDirection", dir); v.setInt(res(c, "id", "kh_bg"), "setColorFilter", bg); v.setOnClickPendingIntent(root, open(c, "app"));
        int head = res(c, "id", "kh_head"); String said = items.length() > 0 || word(s, "empty").isEmpty() ? word(s, "cont") : word(s, "empty"); /* (nothing sent yet, or turned off: its name, never an empty card) */ v.setTextViewText(head, said.isEmpty() ? c.getString(res(c, "string", "kt_home_widget")) : said); v.setTextColor(head, items.length() > 0 ? dim : fg);
        v.removeAllViews(rows);
        for (int i = 0; i < fit[0]; i++) {
            JSONObject x = items.optJSONObject(i); if (x == null) continue; RemoteViews r = new RemoteViews(c.getPackageName(), res(c, "layout", "kt_home_row")); int pic = res(c, "id", "kr_pic"), title = res(c, "id", "kr_title"), sub = res(c, "id", "kr_sub"), bar = res(c, "id", "kr_bar");
            Bitmap b = wide ? picture(c, x.optString("p"), false) : null; if (!wide) r.setViewVisibility(pic, View.GONE); else if (b != null) r.setImageViewBitmap(pic, b); else r.setImageViewResource(pic, res(c, "drawable", "kt_home_none"));
            r.setTextViewText(title, x.optString("t")); r.setTextColor(title, fg); r.setTextViewText(sub, x.optString("s")); r.setTextColor(sub, dim);
            int pct = x.optInt("pct"); r.setViewVisibility(bar, pct > 0 ? View.VISIBLE : View.GONE); if (pct > 0) { r.setProgressBar(bar, 100, pct, false); if (Build.VERSION.SDK_INT >= 31) r.setColorStateList(bar, "setProgressTintList", android.content.res.ColorStateList.valueOf(accent)); }
            r.setOnClickPendingIntent(res(c, "id", "kr_row"), open(c, x.optString("u"))); v.addView(rows, r);
        }
        int th = res(c, "id", "kh_today_head"), tl = res(c, "id", "kh_today"); v.setViewVisibility(th, fit[1] > 0 ? View.VISIBLE : View.GONE); v.setTextViewText(th, word(s, "today")); v.setTextColor(th, dim); JSONObject links = s.optJSONObject("links"); if (links != null) v.setOnClickPendingIntent(th, open(c, links.optString("today"))); v.removeAllViews(tl);
        for (int i = 0; i < fit[1]; i++) { JSONObject x = today.optJSONObject(i); if (x == null) continue; RemoteViews r = new RemoteViews(c.getPackageName(), res(c, "layout", "kt_home_line")); int a = res(c, "id", "kl_title"), b = res(c, "id", "kl_time"); r.setTextViewText(a, x.optString("t")); r.setTextColor(a, fg); r.setTextViewText(b, x.optString("s")); r.setTextColor(b, dim); r.setOnClickPendingIntent(res(c, "id", "kl_row"), open(c, x.optString("u"))); v.addView(tl, r); }
        int box = res(c, "id", "kh_dl"), text = res(c, "id", "kh_dl_text"), btn = res(c, "id", "kh_dl_btn"); v.setViewVisibility(box, d != null ? View.VISIBLE : View.GONE);
        if (d != null) {
            v.setTextViewText(text, word(s, "downloads") + " · " + d.n + " · " + (d.paused ? word(s, "paused") : d.pct + "%" + (d.speed.isEmpty() ? "" : " · \u2066" + d.speed + "\u2069"))); v.setTextColor(text, fg); if (links != null) v.setOnClickPendingIntent(text, open(c, links.optString("downloads")));
            v.setImageViewResource(btn, res(c, "drawable", d.paused ? "kt_home_go" : "kt_home_pause")); v.setInt(btn, "setColorFilter", accent); v.setContentDescription(btn, word(s, d.paused ? "resume" : "pause")); v.setOnClickPendingIntent(btn, KtService.action(c, d.paused ? KtService.ACT_RESUME_ALL : KtService.ACT_PAUSE_ALL));
        }
        return v;
    }

    /** The app icon's own menu: what else was being watched, beside its four fixed places. */
    private static void shortcuts(Context c, JSONObject s) {
        List<androidx.core.content.pm.ShortcutInfoCompat> out = new ArrayList<>(); JSONArray items = s.optJSONArray("items");
        // (The icon's own four — res/xml/shortcuts.xml — count too, and «Continue watching» among them opens the newest: here the next two after it.)
        int room = Math.min(2, androidx.core.content.pm.ShortcutManagerCompat.getMaxShortcutCountPerActivity(c) - 4);
        for (int i = 1; items != null && i < Math.min(1 + room, items.length()); i++) {
            JSONObject x = items.optJSONObject(i); if (x == null) continue; Bitmap b = picture(c, x.optString("p"), true); String t = x.optString("t");
            out.add(make(c, "kt-cont-" + i, t, x.optString("s").isEmpty() ? t : t + " · " + x.optString("s"), x.optString("u"), b == null ? androidx.core.graphics.drawable.IconCompat.createWithResource(c, res(c, "drawable", "kt_sc_play")) : androidx.core.graphics.drawable.IconCompat.createWithAdaptiveBitmap(b), i));
        }
        try { if (out.isEmpty()) androidx.core.content.pm.ShortcutManagerCompat.removeAllDynamicShortcuts(c); else androidx.core.content.pm.ShortcutManagerCompat.setDynamicShortcuts(c, out); } catch (Throwable ignored) { /* the launcher's limit: at the next start */ }
    }
    private static androidx.core.content.pm.ShortcutInfoCompat make(Context c, String id, String label, String full, String link, androidx.core.graphics.drawable.IconCompat icon, int rank) {
        return new androidx.core.content.pm.ShortcutInfoCompat.Builder(c, id).setShortLabel(label.isEmpty() ? id : label).setLongLabel(full.isEmpty() ? id : full).setIcon(icon).setRank(rank)
            .setIntent(new Intent(Intent.ACTION_VIEW, Uri.parse(link), c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)).build();
    }

    /* ---------- the pictures: small files beside the app's own, those no longer shown let go ---------- */
    private static File dir(Context c) { File d = new File(c.getFilesDir(), "kt-home"); d.mkdirs(); return d; }
    private static File fileOf(Context c, String p) { return new File(dir(c), Integer.toHexString(p.hashCode()) + "-" + p.length()); }
    private static void pictures(Context c, JSONObject s) {
        Set<String> keep = new HashSet<>(); JSONArray items = s.optJSONArray("items");
        for (int i = 0; items != null && i < items.length(); i++) { JSONObject x = items.optJSONObject(i); String p = x == null ? "" : x.optString("p"); if (p.isEmpty()) continue; File f = fileOf(c, p); keep.add(f.getName()); if (!f.exists()) try { byte[] b = p.startsWith("data:") ? android.util.Base64.decode(p.substring(p.indexOf(',') + 1), android.util.Base64.DEFAULT) : p.startsWith("https://") ? fetch(p) : null; if (b != null && b.length > 0) try (FileOutputStream o = new FileOutputStream(f)) { o.write(b); } } catch (Exception ignored) { f.delete(); } }
        File[] fs = dir(c).listFiles(); if (fs != null) for (File f : fs) if (!keep.contains(f.getName())) f.delete();
    }
    private static byte[] fetch(String u) throws Exception {
        java.net.HttpURLConnection h = KrDoh.openFollowing(new java.net.URL(u)); /* (the DNS chosen in Settings, at every hop) */ h.setConnectTimeout(8000); h.setReadTimeout(8000);
        try (InputStream in = h.getInputStream()) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) { o.write(b, 0, n); if (o.size() > 4 << 20) throw new java.io.IOException("too large"); } return o.toByteArray(); } finally { h.disconnect(); }
    }
    /** Cut to 16:9 with round corners for a row, or square with a margin for an icon. */
    private static Bitmap picture(Context c, String p, boolean icon) {
        if (p.isEmpty()) return null; File f = fileOf(c, p); if (!f.exists()) return null;
        try {
            BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeFile(f.getPath(), o); int k = 1; while (o.outWidth / (k * 2) >= 320) k *= 2; o.inJustDecodeBounds = false; o.inSampleSize = k; Bitmap b = BitmapFactory.decodeFile(f.getPath(), o); if (b == null) return null;
            int w = icon ? 216 : 256, h = icon ? 216 : 144; float want = (float) w / h, is = (float) b.getWidth() / b.getHeight(); int cw = is > want ? Math.round(b.getHeight() * want) : b.getWidth(), ch = is > want ? b.getHeight() : Math.round(b.getWidth() / want); int x = (b.getWidth() - cw) / 2, y = is > want ? 0 : Math.round((b.getHeight() - ch) * 0.25f);
            Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); Canvas cv = new Canvas(out); Paint pt = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            if (!icon) { cv.drawRoundRect(new RectF(0, 0, w, h), 24, 24, pt); pt.setXfermode(new android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.SRC_IN)); }
            cv.drawBitmap(b, new Rect(x, y, x + cw, y + ch), new Rect(0, 0, w, h), pt); return out;
        } catch (Throwable t) { return null; }
    }
}
