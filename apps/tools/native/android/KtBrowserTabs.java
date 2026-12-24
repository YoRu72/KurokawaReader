package app.kurokawa.tools;

import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.GridView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** The open tabs as a grid over the page: a small picture, the name and the site of each, the one in use outlined; a swipe or × closes one. The private ones apart. */
final class KtBrowserTabs extends LinearLayout implements KtBrowserActivity.Panel {
    private final KtBrowserActivity b; private final KtBrowserUi ui; boolean priv; private final GridView grid; private final FrameLayout mid; private final LinearLayout seg; private final List<KtBrowserActivity.Tab> l = new ArrayList<>(); private final BaseAdapter a;

    KtBrowserTabs(KtBrowserActivity b, boolean priv) {
        super(b); this.b = b; ui = b.ui; this.priv = priv; setOrientation(VERTICAL); setBackgroundColor(ui.bg()); setClickable(true);
        LinearLayout top = ui.line(); top.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4)); top.addView(ui.iconButton("back", ui.w("back", "Back"), v -> b.closePanel())); seg = ui.line(); seg.setGravity(Gravity.CENTER); top.addView(seg, new LayoutParams(0, ui.dp(48), 1f)); top.addView(ui.iconButton("menu", ui.w("menu", "Menu"), v -> more())); addView(top);
        mid = new FrameLayout(b); addView(mid, new LayoutParams(KtBrowserUi.FULL, 0, 1f)); grid = new GridView(b); grid.setNumColumns(Math.max(2, getResources().getConfiguration().screenWidthDp / 200)); grid.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(16)); grid.setClipToPadding(false); grid.setHorizontalSpacing(ui.dp(8)); grid.setVerticalSpacing(ui.dp(8)); grid.setSelector(new android.graphics.drawable.ColorDrawable(0)); mid.addView(grid);
        a = new BaseAdapter() { @Override public int getCount() { return l.size(); } @Override public Object getItem(int i) { return l.get(i); } @Override public long getItemId(int i) { return i; } @Override public View getView(int i, View old, ViewGroup p) { return card(l.get(i)); } }; grid.setAdapter(a);
        LinearLayout foot = ui.line(); foot.setPadding(ui.dp(12), ui.dp(8), ui.dp(12), ui.dp(8)); addIn = ui.button("", true, v -> { if (this.priv) b.privateTab(); else b.newTab(null, false); }); foot.addView(addIn, KtBrowserUi.grow()); addView(foot); fill(); grid.setSelection(Math.max(0, l.indexOf(b.cur)));
    }
    private final TextView addIn;
    @Override public View view() { return this; }
    @Override public boolean back() { return false; }
    @Override public void again() { fill(); }

    void fill() {
        l.clear(); int n = 0, p = 0; for (KtBrowserActivity.Tab t : b.tabs) { if (t.priv) p++; else n++; if (t.priv == priv) l.add(t); } seg.removeAllViews();
        seg.addView(half(ui.w("tabsN", "Open tabs: {n}", "n", ui.n(n)), !priv, v -> { priv = false; fill(); })); seg.addView(half(ui.w("privateN", "Private: {n}", "n", ui.n(p)), priv, v -> { priv = true; fill(); }));
        addIn.setText(priv ? ui.w("newPrivate", "New private tab") : ui.w("newTab", "New tab")); a.notifyDataSetChanged(); while (mid.getChildCount() > 1) mid.removeViewAt(1);
        if (l.isEmpty()) { View reopen = priv || KtBrowserStore.closed(b).length() == 0 ? null : ui.button(ui.w("closedTabs", "Closed lately"), false, v -> b.closedSheet()); mid.addView(ui.empty(priv ? "private" : "tabs", priv ? ui.w("privateHint", "Keeps no history; its sign-ins are forgotten when it is closed.") : ui.w("noTabs", "No open tabs"), reopen), new FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.WRAP, Gravity.CENTER)); }
    }
    private View half(String s, boolean on, OnClickListener go) { TextView t = ui.button(s, false, go); t.setBackground(ui.press(on ? ui.high() : 0, 24)); t.setTextColor(on ? ui.fg() : ui.muted()); t.setSelected(on); return t; }

    private View card(KtBrowserActivity.Tab t) {
        LinearLayout c = ui.col(); GradientDrawable g = ui.shape(ui.box(), 18); if (t == b.cur) g.setStroke(ui.dp(2), ui.accent()); c.setBackground(g); int in = ui.dp(4); c.setPadding(in, in, in, in);
        LinearLayout top = ui.line(); LinearLayout names = ui.col(); TextView nm = ui.text(t.name(), 14, ui.fg(), t == b.cur); nm.setTextDirection(TEXT_DIRECTION_FIRST_STRONG); nm.setSingleLine(true); nm.setEllipsize(android.text.TextUtils.TruncateAt.END); names.addView(nm); String u = t.under(); if (!u.isEmpty()) { TextView d = ui.text(u, 12, ui.muted(), false); d.setTextDirection(TEXT_DIRECTION_FIRST_STRONG); d.setSingleLine(true); d.setEllipsize(android.text.TextUtils.TruncateAt.END); names.addView(d); }
        LinearLayout.LayoutParams ip = KtBrowserUi.lp(ui.dp(20), ui.dp(20)); ip.setMarginStart(ui.dp(8)); ip.setMarginEnd(ui.dp(8)); boolean start = KtBrowserNav.start(t.url()); top.addView(start ? ui.iconView("tabs", ui.muted(), 18) : ui.site(t.url(), 20), ip); top.addView(names, KtBrowserUi.grow()); top.addView(ui.iconButton("close", ui.w("closeTab", "Close tab"), v -> close(t))); c.addView(top);
        // (The picture stands for the page: its own place in the card, a tint until there is one.)
        ImageView pic = new Top(); pic.setBackground(ui.shape(ui.high(), 14)); pic.setClipToOutline(true); if (t.priv || start) pic.setImageDrawable(null); else KtBrowserKeep.into(b, pic, KtBrowserKeep.tab(t.id), null); c.addView(pic, KtBrowserUi.lp(KtBrowserUi.FULL, ui.dp(168)));
        Swipe s = new Swipe(t); s.addView(c, new FrameLayout.LayoutParams(KtBrowserUi.FULL, KtBrowserUi.WRAP)); s.setClickable(true); s.setFocusable(true); s.setContentDescription(t.name() + (t == b.cur ? ", " + ui.w("tabHere", "In use") : "")); s.setOnClickListener(v -> b.show(t)); return s;
    }
    private void close(KtBrowserActivity.Tab t) { b.closeFromList(t); fill(); }

    /** A picture as wide as its place, from the page's top down. */
    private final class Top extends ImageView {
        Top() { super(b); setScaleType(ScaleType.MATRIX); }
        @Override protected boolean setFrame(int l, int t, int r, int m) { android.graphics.drawable.Drawable d = getDrawable(); if (d != null && d.getIntrinsicWidth() > 0) { android.graphics.Matrix x = new android.graphics.Matrix(); float k = (r - l) / (float) d.getIntrinsicWidth(); x.setScale(k, k); setImageMatrix(x); } return super.setFrame(l, t, r, m); }
    }
    /** A card pushed aside: past a third of its width, or quickly, it goes. */
    private final class Swipe extends FrameLayout {
        private final KtBrowserActivity.Tab t; private float x0, y0; private boolean on; private android.view.VelocityTracker vt; private final int slop = android.view.ViewConfiguration.get(b).getScaledTouchSlop();
        Swipe(KtBrowserActivity.Tab t) { super(b); this.t = t; }
        @Override public boolean onInterceptTouchEvent(MotionEvent e) { return track(e); }
        @Override public boolean onTouchEvent(MotionEvent e) {
            boolean was = on; track(e); if (!on && !was) return super.onTouchEvent(e); if (!was) { MotionEvent c = MotionEvent.obtain(e); c.setAction(MotionEvent.ACTION_CANCEL); super.onTouchEvent(c); c.recycle(); }
            if (e.getActionMasked() == MotionEvent.ACTION_MOVE) { float d = e.getRawX() - x0; setTranslationX(d); setAlpha(Math.max(.2f, 1 - Math.abs(d) / getWidth())); }
            else if (e.getActionMasked() == MotionEvent.ACTION_UP || e.getActionMasked() == MotionEvent.ACTION_CANCEL) {
                float d = getTranslationX(), v = 0; if (vt != null) { vt.computeCurrentVelocity(1000); v = vt.getXVelocity(); vt.recycle(); vt = null; } on = false; boolean go = e.getActionMasked() == MotionEvent.ACTION_UP && (Math.abs(d) > getWidth() / 3f || Math.abs(v) > ui.dp(900) && Math.signum(v) == Math.signum(d));
                if (go) animate().translationX(Math.signum(d) * getWidth()).alpha(0).setDuration(120).withEndAction(() -> close(t)); else animate().translationX(0).alpha(1).setDuration(160);
            }
            return true;
        }
        private boolean track(MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN: x0 = e.getRawX(); y0 = e.getRawY(); on = false; vt = android.view.VelocityTracker.obtain(); break;
                case MotionEvent.ACTION_MOVE: if (!on && Math.abs(e.getRawX() - x0) > slop && Math.abs(e.getRawX() - x0) > 1.5f * Math.abs(e.getRawY() - y0)) { on = true; x0 = e.getRawX(); getParent().requestDisallowInterceptTouchEvent(true); } break;
                default: break;
            }
            // (By where the finger is on the screen: the card itself moves under it.)
            if (vt != null) { MotionEvent r = MotionEvent.obtain(e); r.setLocation(e.getRawX(), e.getRawY()); vt.addMovement(r); r.recycle(); } return on;
        }
    }

    private void more() {
        LinearLayout c = ui.col(); final android.app.Dialog[] d = new android.app.Dialog[1]; JSONArray gone = KtBrowserStore.closed(b); boolean other = l.contains(b.cur) && l.size() > 1;
        if (other) c.addView(ui.row("tabs", ui.w("closeOthers", "Close the others"), null, null, v -> { d[0].dismiss(); List<KtBrowserActivity.Tab> x = new ArrayList<>(l); x.remove(b.cur); b.closeMany(x); fill(); }));
        if (!l.isEmpty()) c.addView(ui.row("close", ui.w("closeAll", "Close all"), null, null, v -> { d[0].dismiss(); b.closeMany(new ArrayList<>(l)); fill(); }));
        if (gone.length() > 0) c.addView(ui.row("clock", ui.w("closedTabs", "Closed lately"), null, null, v -> { d[0].dismiss(); b.closedSheet(); }));
        if (c.getChildCount() == 0) c.addView(ui.empty("tabs", ui.w("noTabs", "No open tabs"), null)); d[0] = ui.sheet(null, c, null); d[0].show();
    }
}
