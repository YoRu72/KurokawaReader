package app.kurokawa.tools;

import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

/** The bookmarks — their folders, moved by dragging — or the history by day, over the page, searched. */
final class KtBrowserLists extends LinearLayout implements KtBrowserActivity.Panel {
    private final KtBrowserActivity b; private final KtBrowserUi ui; private final boolean marks; private String folder, q = ""; private final TextView title; private final LinearLayout acts; private final EditText find; private final FrameLayout mid; private final ListView list; private final BaseAdapter a;
    /** A folder or a day (String), a page (JSONObject). */
    private final List<Object> rows = new ArrayList<>(); private Object held;

    KtBrowserLists(KtBrowserActivity b, boolean marks, String folder) {
        super(b); this.b = b; ui = b.ui; this.marks = marks; this.folder = folder; setOrientation(VERTICAL); setBackgroundColor(ui.bg()); setClickable(true);
        LinearLayout top = ui.line(); top.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4)); top.addView(ui.iconButton("back", ui.w("back", "Back"), v -> { if (!back()) b.closePanel(); })); title = ui.text("", 20, ui.fg(), true); title.setSingleLine(true); title.setEllipsize(android.text.TextUtils.TruncateAt.END); title.setPadding(ui.dp(8), 0, ui.dp(8), 0); top.addView(title, KtBrowserUi.grow()); acts = ui.line(); top.addView(acts); addView(top, KtBrowserUi.lp(KtBrowserUi.FULL, ui.dp(56)));
        find = ui.field(marks ? ui.w("findMarks", "Search bookmarks") : ui.w("findHistory", "Search history"), false); LinearLayout.LayoutParams fp = KtBrowserUi.lp(KtBrowserUi.FULL, ui.dp(48)); fp.setMargins(ui.dp(12), 0, ui.dp(12), ui.dp(8)); addView(find, fp); KtBrowserUi.typed(find, s -> { q = s.trim().toLowerCase(Locale.ROOT); fill(); });
        mid = new FrameLayout(b); addView(mid, new LayoutParams(KtBrowserUi.FULL, 0, 1f)); list = new ListView(b); list.setDivider(null); list.setPadding(ui.dp(4), 0, ui.dp(4), ui.dp(24)); list.setClipToPadding(false); list.setSelector(new android.graphics.drawable.ColorDrawable(0)); mid.addView(list);
        a = new BaseAdapter() {
            @Override public int getCount() { return rows.size(); } @Override public Object getItem(int i) { return rows.get(i); } @Override public long getItemId(int i) { return i; } @Override public boolean areAllItemsEnabled() { return false; } @Override public boolean isEnabled(int i) { return marks || rows.get(i) instanceof JSONObject; }
            @Override public View getView(int i, View old, ViewGroup p) { return row(rows.get(i)); }
        }; list.setAdapter(a); list.setOnItemClickListener((l, v, i, id) -> { Object o = rows.get(i); if (o instanceof String) { this.folder = (String) o; fill(); list.setSelection(0); } else { b.closePanel(); b.go(((JSONObject) o).optString("url")); } });
        if (marks) new KtBrowserDrag(list, b.root, ui.dp(56), new KtBrowserDrag.Into() {
            @Override public boolean may(int i) { boolean m = q.isEmpty() && rows.get(i) instanceof JSONObject; held = m ? rows.get(i) : null; a.notifyDataSetChanged(); return m; }
            @Override public boolean move(int from, int to) { if (rows.get(to) instanceof String) return false; rows.add(to, rows.remove(from)); a.notifyDataSetChanged(); return true; }
            @Override public void hold(int i) { more(rows.get(i)); }
            @Override public void drop(int i, int on) {
                held = null; a.notifyDataSetChanged(); if (on < 0 || !(rows.get(i) instanceof JSONObject)) return; String u = ((JSONObject) rows.get(i)).optString("url");
                if (rows.get(on) instanceof String) { KtBrowserStore.change(b, KtBrowserStore.o("moveMark", "url", u, "folder", rows.get(on))); b.snack(ui.w("movedTo", "Moved to {name}", "name", "\u2068" + rows.get(on) + "\u2069"), null, null); fill(); }
                else KtBrowserStore.change(b, i + 1 < rows.size() ? KtBrowserStore.o("moveMark", "url", u, "before", ((JSONObject) rows.get(i + 1)).optString("url")) : KtBrowserStore.o("moveMark", "url", u, "folder", KtBrowserLists.this.folder));
            }
        }); else list.setOnItemLongClickListener((l, v, i, id) -> { more(rows.get(i)); return true; });
        fill();
    }
    @Override public View view() { return this; }
    /** Out of the search, then out of the folder. */
    @Override public boolean back() { if (!q.isEmpty()) { find.setText(""); return true; } if (!folder.isEmpty()) { folder = ""; fill(); return true; } return false; }
    @Override public void again() { fill(); }

    void fill() {
        rows.clear(); JSONArray l = marks ? KtBrowserStore.bookmarks(b) : KtBrowserStore.history(b), f = KtBrowserBook.list(KtBrowserStore.book(b), "folders"); String day = null; if (marks && !folder.isEmpty()) { boolean there = false; for (int i = 0; i < f.length(); i++) there |= folder.equals(f.optString(i)); if (!there) folder = ""; }
        if (marks && folder.isEmpty()) for (int i = 0; i < f.length(); i++) if (q.isEmpty() || f.optString(i).toLowerCase(Locale.ROOT).contains(q)) rows.add(f.optString(i));
        for (int i = 0; i < l.length(); i++) {
            JSONObject o = l.optJSONObject(i); if (o == null) continue; if (!q.isEmpty()) { if (KtBrowserNav.fit(q, o.optString("url"), o.optString("title")) == 0) continue; } else if (marks && !o.optString("folder").equals(folder)) continue;
            if (!marks) { String d = day(o.optLong("at")); if (!d.equals(day)) rows.add(day = d); } rows.add(o);
        }
        title.setText(!marks ? ui.w("history", "History") : folder.isEmpty() ? ui.w("bookmarks", "Bookmarks") : folder); acts.removeAllViews();
        if (!marks) { if (l.length() > 0) acts.addView(ui.iconButton("trash", ui.w("clearHistory", "Clear history"), v -> { JSONArray was = KtBrowserStore.history(b); KtBrowserStore.change(b, KtBrowserStore.o("clearHistory")); fill(); b.snack(ui.w("cleared", "Cleared"), ui.w("undo", "Undo"), () -> { KtBrowserStore.change(b, KtBrowserStore.o("putHistory", "list", was)); fill(); }); })); }
        else if (folder.isEmpty()) acts.addView(ui.iconButton("plus", ui.w("newFolder", "New folder"), v -> b.folderName("", n -> { KtBrowserStore.change(b, KtBrowserStore.o("addFolder", "name", n)); fill(); }))); else acts.addView(ui.iconButton("menu", ui.w("menu", "Menu"), v -> more(folder)));
        a.notifyDataSetChanged(); while (mid.getChildCount() > 1) mid.removeViewAt(1);
        if (rows.isEmpty()) mid.addView(ui.empty(marks ? folder.isEmpty() ? "bookmark" : "folder" : "clock", !q.isEmpty() ? ui.w("findNone", "Nothing found") : marks ? folder.isEmpty() ? ui.w("noBookmarks", "No bookmarks yet.") : ui.w("folderEmpty", "Nothing in this folder yet") : ui.w("noHistory", "No pages opened yet."), null), new FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.WRAP, Gravity.CENTER));
    }
    private Locale locale() { String s = ui.w("lang", "en"); return Locale.forLanguageTag(s + "-u-nu-latn"); }
    private String day(long at) {
        Calendar now = Calendar.getInstance(), c = Calendar.getInstance(); c.setTimeInMillis(at); if (same(now, c)) return ui.w("today", "Today"); now.add(Calendar.DAY_OF_YEAR, -1); if (same(now, c)) return ui.w("yesterday", "Yesterday"); Locale l = locale();
        return ui.digits(new java.text.SimpleDateFormat(android.text.format.DateFormat.getBestDateTimePattern(l, c.get(Calendar.YEAR) == Calendar.getInstance().get(Calendar.YEAR) ? "EEEEdMMMM" : "dMMMMy"), l).format(new java.util.Date(at)));
    }
    private static boolean same(Calendar x, Calendar y) { return x.get(Calendar.YEAR) == y.get(Calendar.YEAR) && x.get(Calendar.DAY_OF_YEAR) == y.get(Calendar.DAY_OF_YEAR); }

    private View row(Object o) {
        if (o instanceof String && !marks) { TextView t = ui.text((String) o, 14, ui.muted(), true); t.setPadding(ui.dp(12), ui.dp(16), ui.dp(12), ui.dp(4)); if (android.os.Build.VERSION.SDK_INT >= 28) t.setAccessibilityHeading(true); return t; }
        View end = ui.iconButton("menu", ui.w("menu", "Menu"), v -> more(o)); LinearLayout r;
        if (o instanceof String) { int n = 0; JSONArray l = KtBrowserStore.bookmarks(b); for (int i = 0; i < l.length(); i++) if (o.equals(l.optJSONObject(i).optString("folder"))) n++; r = ui.row("folder", (String) o, ui.w("pagesN", "Pages: {n}", "n", ui.n(n)), end, null); }
        else { JSONObject p = (JSONObject) o; String u = p.optString("url"), t = p.optString("title"), d = KtBrowserNav.under(t, u); if (!marks) { String when = ui.digits(android.text.format.DateFormat.getTimeFormat(b).format(new java.util.Date(p.optLong("at")))); d = d.isEmpty() ? when : when + " · \u2066" + d + "\u2069"; } else if (!q.isEmpty() && !p.optString("folder").isEmpty()) d = p.optString("folder") + (d.isEmpty() ? "" : " · \u2066" + d + "\u2069"); r = ui.rowOf(ui.site(u, 28), KtBrowserNav.name(t, u), d, end, null); }
        // (The list answers the tap; the row's own button keeps its own.)
        r.setDescendantFocusability(FOCUS_BLOCK_DESCENDANTS); r.setBackground(ui.press(0, 14)); r.setMinimumHeight(ui.dp(56)); r.setAlpha(o == held ? .25f : 1f); return r;
    }
    private void more(Object o) {
        if (o instanceof String) { b.folderMenu((String) o, this::fill); return; } JSONObject p = (JSONObject) o; if (marks) { b.markMenu(p, this::fill); return; }
        String u = p.optString("url"), site = KtWebRules.siteOfUrl(u); LinearLayout l = ui.col(); final android.app.Dialog[] d = new android.app.Dialog[1]; JSONArray was = KtBrowserStore.history(b); Runnable undo = () -> { KtBrowserStore.back(b, "history", was); fill(); };
        l.addView(ui.row("tabs", ui.w("openTab", "Open in a new tab"), null, null, v -> { d[0].dismiss(); b.openBehind(null, u, null, false); })); l.addView(ui.row("copy", ui.w("copyLink", "Copy link"), null, null, v -> { d[0].dismiss(); b.copy(u); }));
        l.addView(ui.row("trash", ui.w("remove", "Remove"), null, null, v -> { d[0].dismiss(); KtBrowserStore.change(b, KtBrowserStore.o("forget", "url", u)); fill(); b.snack(ui.w("removed", "Removed"), ui.w("undo", "Undo"), undo); }));
        if (!site.isEmpty()) l.addView(ui.row("trash", ui.w("removeSite", "Remove all of {site}", "site", "\u2068" + site + "\u2069"), null, null, v -> { d[0].dismiss(); KtBrowserStore.change(b, KtBrowserStore.o("forgetSite", "site", site)); fill(); b.snack(ui.w("removed", "Removed"), ui.w("undo", "Undo"), undo); }));
        d[0] = ui.sheet(KtBrowserNav.name(p.optString("title"), u), l, null); d[0].show();
    }
}
