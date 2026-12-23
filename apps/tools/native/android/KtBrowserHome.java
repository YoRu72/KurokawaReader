package app.kurokawa.tools;

import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.GridView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * The browser's start page, drawn by the app over a blank page (KtBrowserNav.START): the tabs to go on with, the
 * bookmarks as tiles — held to edit, dragged to another place or into a folder —, the last sites. Nothing is fetched
 * for it. The address field is the bar's own.
 */
final class KtBrowserHome extends ScrollView {
    private static final int TILES = 8;
    private final KtBrowserActivity b; private final KtBrowserUi ui; private final LinearLayout col;
    KtBrowserHome(KtBrowserActivity b) { super(b); this.b = b; ui = b.ui; setBackgroundColor(ui.bg()); setFillViewport(true); col = ui.col(); col.setPadding(ui.dp(12), ui.dp(4), ui.dp(12), ui.dp(24)); addView(col, new LayoutParams(KtBrowserUi.FULL, KtBrowserUi.WRAP)); setVerticalScrollBarEnabled(false); }

    private void head(String name, String more, Runnable on) {
        LinearLayout l = ui.line(); l.setMinimumHeight(ui.dp(48)); l.setPaddingRelative(ui.dp(8), ui.dp(8), 0, 0); TextView t = ui.text(name, 16, ui.fg(), true); if (android.os.Build.VERSION.SDK_INT >= 28) t.setAccessibilityHeading(true); l.addView(t, KtBrowserUi.grow());
        if (more != null) { TextView m = ui.button(more, false, v -> on.run()); m.setBackground(ui.press(0, 24)); m.setTextColor(ui.accent()); l.addView(m); } col.addView(l);
    }
    void fill() {
        col.removeAllViews(); boolean priv = b.cur != null && b.cur.priv; setBackgroundColor(ui.bg());
        if (priv) { col.addView(ui.empty("private", ui.w("privateHint", "Keeps no history; its sign-ins are forgotten when it is closed."), null)); }
        List<KtBrowserActivity.Tab> open = new ArrayList<>(); for (KtBrowserActivity.Tab t : b.tabs) if (t != b.cur && !t.priv && !KtBrowserNav.start(t.url())) open.add(t); java.util.Collections.sort(open, (x, y) -> Long.compare(y.at, x.at));
        if (!priv && !open.isEmpty()) {
            head(ui.w("goOn", "Go on where you were"), open.size() > 3 ? ui.w("allTabs", "All tabs: {n}", "n", ui.n(open.size())) : null, () -> b.tabsPanel(false));
            for (int i = 0; i < Math.min(3, open.size()); i++) { KtBrowserActivity.Tab t = open.get(i); col.addView(ui.rowOf(ui.site(t.url(), 28), t.name(), t.under(), null, v -> b.show(t))); }
        }
        List<Object> tiles = tiles(); JSONArray marks = KtBrowserStore.bookmarks(b); boolean more = tiles.size() > TILES;
        if (!tiles.isEmpty()) { head(ui.w("bookmarks", "Bookmarks"), ui.w("all", "Show all"), () -> b.lists(true, "")); col.addView(grid(more ? new ArrayList<>(tiles.subList(0, TILES)) : tiles), KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP)); }
        JSONArray seen = KtBrowserStore.history(b); java.util.LinkedHashMap<String, JSONObject> sites = new java.util.LinkedHashMap<>(); for (int i = 0; i < seen.length() && sites.size() < 5; i++) { JSONObject o = seen.optJSONObject(i); String s = KtBrowserNav.host(o.optString("url")); if (!s.isEmpty() && !sites.containsKey(s)) sites.put(s, o); }
        if (!priv && !sites.isEmpty()) { head(ui.w("lastSites", "Last sites"), ui.w("history", "History"), () -> b.lists(false, "")); for (JSONObject o : sites.values()) col.addView(ui.rowOf(ui.site(o.optString("url"), 28), KtBrowserNav.name(o.optString("title"), o.optString("url")), KtBrowserNav.under(o.optString("title"), o.optString("url")), null, v -> b.go(o.optString("url")))); }
        if (!priv && open.isEmpty() && marks.length() == 0 && sites.isEmpty()) col.addView(ui.empty("globe", ui.w("startEmpty", "Your bookmarks, your last sites and the tabs you left open will be here."), null));
    }
    /** Folders first, then the bookmarks in none: a String or a JSONObject each. */
    private List<Object> tiles() { List<Object> l = new ArrayList<>(); JSONArray f = KtBrowserBook.list(KtBrowserStore.book(b), "folders"), m = KtBrowserStore.bookmarks(b); for (int i = 0; i < f.length(); i++) l.add(f.optString(i)); for (int i = 0; i < m.length(); i++) if (m.optJSONObject(i).optString("folder").isEmpty()) l.add(m.optJSONObject(i)); return l; }

    private GridView grid(List<Object> items) {
        // (As tall as all its rows: it stands in the page and does not roll by itself.)
        GridView g = new GridView(b) { @Override protected void onMeasure(int w, int h) { super.onMeasure(w, MeasureSpec.makeMeasureSpec(Integer.MAX_VALUE >> 2, MeasureSpec.AT_MOST)); } };
        int cols = Math.max(4, Math.min(8, getResources().getConfiguration().screenWidthDp / 100)); g.setNumColumns(cols); g.setSelector(new android.graphics.drawable.ColorDrawable(0)); g.setVerticalScrollBarEnabled(false); g.setOverScrollMode(OVER_SCROLL_NEVER); final Object[] held = new Object[1];
        BaseAdapter a = new BaseAdapter() {
            @Override public int getCount() { return items.size(); } @Override public Object getItem(int i) { return items.get(i); } @Override public long getItemId(int i) { return i; }
            @Override public View getView(int i, View old, ViewGroup p) {
                Object o = items.get(i); LinearLayout l = ui.col(); l.setGravity(android.view.Gravity.CENTER_HORIZONTAL); l.setPadding(ui.dp(4), ui.dp(8), ui.dp(4), ui.dp(8)); l.setMinimumHeight(ui.dp(96)); l.setBackground(ui.press(0, 16)); android.widget.FrameLayout box = new android.widget.FrameLayout(b); box.setBackground(ui.shape(ui.box(), 18)); String name;
                if (o instanceof String) { name = (String) o; box.addView(ui.iconView("folder", ui.accent(), 26), new android.widget.FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.FULL)); }
                else { JSONObject m = (JSONObject) o; name = KtBrowserNav.name(m.optString("title"), m.optString("url")); ImageView v = ui.site(m.optString("url"), 32); box.addView(v, new android.widget.FrameLayout.LayoutParams(ui.dp(32), ui.dp(32), android.view.Gravity.CENTER)); }
                l.addView(box, KtBrowserUi.lp(ui.dp(56), ui.dp(56))); TextView t = ui.text(name, 12, ui.fg(), false); t.setTextDirection(TEXT_DIRECTION_FIRST_STRONG); t.setTextAlignment(TEXT_ALIGNMENT_CENTER); t.setMaxLines(2); t.setMinLines(2); t.setEllipsize(android.text.TextUtils.TruncateAt.END); t.setPadding(0, ui.dp(6), 0, 0); l.addView(t, KtBrowserUi.lp(KtBrowserUi.FULL, KtBrowserUi.WRAP)); l.setAlpha(o == held[0] ? .25f : 1f); l.setContentDescription(name); return l;
            }
        };
        g.setAdapter(a); g.setOnItemClickListener((l, v, i, id) -> { Object o = items.get(i); if (o instanceof String) b.lists(true, (String) o); else b.go(((JSONObject) o).optString("url")); });
        new KtBrowserDrag(g, b.root, ui.dp(48), new KtBrowserDrag.Into() {
            @Override public boolean may(int i) { boolean m = items.get(i) instanceof JSONObject; held[0] = m ? items.get(i) : null; a.notifyDataSetChanged(); return m; }
            @Override public boolean move(int from, int to) { if (items.get(to) instanceof String) return false; items.add(to, items.remove(from)); a.notifyDataSetChanged(); return true; }
            @Override public void hold(int i) { Object o = items.get(i); if (o instanceof String) b.folderMenu((String) o, KtBrowserHome.this::fill); else b.markMenu((JSONObject) o, KtBrowserHome.this::fill); }
            @Override public void drop(int i, int on) {
                held[0] = null; a.notifyDataSetChanged(); if (on < 0 || !(items.get(i) instanceof JSONObject)) return; JSONObject m = (JSONObject) items.get(i);
                if (items.get(on) instanceof String) { String f = (String) items.get(on); KtBrowserStore.change(b, KtBrowserStore.o("moveMark", "url", m.optString("url"), "folder", f)); b.snack(ui.w("movedTo", "Moved to {name}", "name", "\u2068" + f + "\u2069"), null, null); fill(); return; }
                // (Before the one after it; at the end of the tiles, before the first that is not shown.)
                List<Object> all = tiles(); String before = ""; if (i + 1 < items.size()) before = ((JSONObject) items.get(i + 1)).optString("url"); else if (all.size() > items.size()) before = ((JSONObject) all.get(items.size())).optString("url"); if (!before.equals(m.optString("url"))) KtBrowserStore.change(b, KtBrowserStore.o("moveMark", "url", m.optString("url"), "before", before));
            }
        }); return g;
    }
}
