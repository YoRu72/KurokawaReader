package app.kurokawa.tools;

import android.app.Activity;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.Locale;

/**
 * The app's browser's drawing: its words and colours as the page gave them (the interface's language and theme, not the
 * phone's — src/browserData.ts), the icons, and the few shapes its bars, box and sheets are made of. Targets are 48 dp.
 */
final class KtBrowserUi {
    final Activity a; private final JSONObject words, look; final boolean rtl, dark;
    KtBrowserUi(Activity a, JSONObject dress) {
        this.a = a; JSONObject w = dress.optJSONObject("words"), l = dress.optJSONObject("look"); words = w == null ? new JSONObject() : w; look = l == null ? new JSONObject() : l;
        rtl = look.optBoolean("rtl", false); dark = look.optBoolean("dark", (a.getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES);
    }
    /** A word by its key, `en` when the page gave none. */
    /** (One that begins with foreign letters is still read from the right: «DNS …».) */
    String w(String key, String en) { String s = words.optString(key, ""); return s.isEmpty() ? en : rtl && s.length() > 3 && Character.getDirectionality(s.charAt(0)) == Character.DIRECTIONALITY_LEFT_TO_RIGHT ? "\u200F" + s : s; }
    String w(String key, String en, String hole, String v) { return w(key, en).replace("{" + hole + "}", v); }
    /** A number in the interface's digits. */
    String n(long v) { return digits(Long.toString(v)); }
    String digits(String s) { String d = words.optString("digits", "0123456789"); if (d.length() != 10) return s; StringBuilder b = new StringBuilder(); for (char ch : s.toCharArray()) b.append(ch >= '0' && ch <= '9' ? d.charAt(ch - '0') : ch); return b.toString(); }

    private int c(String key, int dark, int light) { try { String s = look.optString(key, ""); if (!s.isEmpty()) return Color.parseColor(s); } catch (Exception ignored) {} return this.dark ? dark : light; }
    int bg() { return c("bg", 0xFF141218, 0xFFFEF7FF); }
    int fg() { return c("fg", 0xFFE6E0E9, 0xFF1D1B20); }
    int box() { return c("box", 0xFF211F26, 0xFFF3EDF7); }
    int high() { return c("high", 0xFF36343B, 0xFFE6E0E9); }
    int muted() { return c("muted", 0xFFCAC4D0, 0xFF49454F); }
    int accent() { return c("accent", 0xFFD0BCFF, 0xFF6750A4); }
    int onAccent() { return c("onAccent", 0xFF381E72, 0xFFFFFFFF); }
    int error() { return c("error", 0xFFF2B8B5, 0xFFB3261E); }
    int good() { return dark ? 0xFF81C784 : 0xFF2E7D32; }
    int busy() { return dark ? 0xFF90CAF9 : 0xFF1565C0; }

    int dp(float v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, a.getResources().getDisplayMetrics()); }
    GradientDrawable shape(int color, float radius) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(dp(radius)); return g; }
    /** A shape that answers a touch. */
    Drawable press(int color, float radius) { return new RippleDrawable(ColorStateList.valueOf((fg() & 0x00FFFFFF) | 0x22000000), color == 0 ? null : shape(color, radius), shape(Color.WHITE, radius)); }
    LinearLayout col() { LinearLayout l = new LinearLayout(a); l.setOrientation(LinearLayout.VERTICAL); return l; }
    LinearLayout line() { LinearLayout l = new LinearLayout(a); l.setOrientation(LinearLayout.HORIZONTAL); l.setGravity(Gravity.CENTER_VERTICAL); return l; }
    static LinearLayout.LayoutParams lp(int w, int h) { return new LinearLayout.LayoutParams(w, h); }
    static LinearLayout.LayoutParams grow() { return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f); }
    static final int FULL = ViewGroup.LayoutParams.MATCH_PARENT, WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    TextView text(String s, float sp, int color, boolean bold) { TextView t = new TextView(a); t.setText(s); t.setTextSize(sp); t.setTextColor(color); if (bold) t.setTypeface(Typeface.DEFAULT_BOLD); t.setTextDirection(rtl ? View.TEXT_DIRECTION_RTL : View.TEXT_DIRECTION_LTR); t.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); return t; }
    /** An address, left to right in every language. */
    TextView addr(String s, float sp, int color, boolean bold) { TextView t = text(s, sp, color, bold); t.setTextDirection(View.TEXT_DIRECTION_LTR); return t; }
    TextView button(String label, boolean filled, View.OnClickListener on) {
        TextView b = text(label, 14, filled ? onAccent() : fg(), true); b.setGravity(Gravity.CENTER); b.setTextAlignment(View.TEXT_ALIGNMENT_CENTER); b.setMinHeight(dp(48)); b.setPadding(dp(14), dp(6), dp(14), dp(6)); b.setBackground(press(filled ? accent() : high(), 24)); b.setClickable(true); b.setFocusable(true); b.setOnClickListener(on); role(b); return b;
    }
    /** Read out as a button. */
    static void role(View v) { v.setAccessibilityDelegate(new View.AccessibilityDelegate() { @Override public void onInitializeAccessibilityNodeInfo(View h, android.view.accessibility.AccessibilityNodeInfo i) { super.onInitializeAccessibilityNodeInfo(h, i); i.setClassName("android.widget.Button"); } }); }
    ImageView iconView(String name, int color, float size) { ImageView v = new ImageView(a); v.setImageDrawable(new Icon(name, color, dp(size))); v.setScaleType(ImageView.ScaleType.CENTER); return v; }
    ImageView iconButton(String name, String label, View.OnClickListener on) {
        ImageView v = iconView(name, fg(), 22); v.setMinimumWidth(dp(48)); v.setMinimumHeight(dp(48)); v.setLayoutParams(lp(dp(48), dp(48))); v.setBackground(press(0, 24)); v.setContentDescription(label); if (android.os.Build.VERSION.SDK_INT >= 26) v.setTooltipText(label); v.setClickable(true); v.setFocusable(true); v.setOnClickListener(on); role(v); return v;
    }
    /** A sheet's row: an icon, a name (and a detail under it), and `end` at its end. */
    LinearLayout row(String icon, CharSequence name, String detail, View end, View.OnClickListener on) { return rowOf(icon == null ? null : iconView(icon, muted(), 22), name, detail, end, on); }
    /** The same with any view of 28 dp before the name: a site's icon. */
    LinearLayout rowOf(View icon, CharSequence name, String detail, View end, View.OnClickListener on) {
        LinearLayout r = line(); r.setMinimumHeight(dp(52)); r.setPadding(dp(12), dp(4), dp(6), dp(4)); if (icon != null) r.addView(icon, lp(dp(28), dp(28)));
        LinearLayout t = col(); t.setPaddingRelative(icon != null ? dp(12) : dp(2), 0, dp(8), 0); TextView nm = text("", 15, fg(), false); nm.setText(name); nm.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG); nm.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); nm.setMaxLines(2); nm.setEllipsize(android.text.TextUtils.TruncateAt.END); t.addView(nm);
        if (detail != null && !detail.isEmpty()) { TextView d = text(detail, 13, muted(), false); d.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG); d.setMaxLines(3); d.setEllipsize(android.text.TextUtils.TruncateAt.END); t.addView(d); }
        r.addView(t, grow()); if (end != null) r.addView(end); if (on != null) { r.setBackground(press(0, 14)); r.setClickable(true); r.setFocusable(true); r.setOnClickListener(on); } return r;
    }
    /** A site's icon as the web view last gave it, its first letter until then (nothing is fetched for it). */
    ImageView site(String url, float size) { ImageView v = new ImageView(a); v.setScaleType(ImageView.ScaleType.FIT_CENTER); siteInto(v, url, size); return v; }
    void siteInto(ImageView v, String url, float size) { String h = KtBrowserNav.host(url); v.setPadding(0, 0, 0, 0); KtBrowserKeep.into(a, v, KtBrowserKeep.icon(h), new Letter(h, dp(size))); }
    /** A field to type in, a pill of 48 dp. */
    android.widget.EditText field(String hint, boolean address) {
        android.widget.EditText e = new android.widget.EditText(a); e.setSingleLine(true); e.setTextSize(15); e.setTextColor(fg()); e.setHintTextColor(muted()); e.setHint(hint); e.setBackground(shape(box(), 24)); e.setPadding(dp(16), 0, dp(16), 0); e.setMinHeight(dp(48));
        e.setInputType(android.text.InputType.TYPE_CLASS_TEXT | (address ? android.text.InputType.TYPE_TEXT_VARIATION_URI : android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES)); e.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI | android.view.inputmethod.EditorInfo.IME_ACTION_DONE); if (address) e.setTextDirection(View.TEXT_DIRECTION_LTR); else { e.setTextDirection(rtl ? View.TEXT_DIRECTION_ANY_RTL : View.TEXT_DIRECTION_FIRST_STRONG); e.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); } return e;
    }
    static void typed(android.widget.EditText e, java.util.function.Consumer<String> on) { e.addTextChangedListener(new android.text.TextWatcher() { @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {} @Override public void onTextChanged(CharSequence s, int a, int b, int c) { on.accept(s.toString()); } @Override public void afterTextChanged(android.text.Editable x) {} }); }
    /** A list with nothing in it yet: what would be there. */
    LinearLayout empty(String icon, String said, View act) { LinearLayout l = col(); l.setGravity(Gravity.CENTER); l.setPadding(dp(32), dp(40), dp(32), dp(40)); l.addView(iconView(icon, muted(), 40), lp(dp(48), dp(48))); TextView t = text(said, 15, muted(), false); t.setTextAlignment(View.TEXT_ALIGNMENT_CENTER); t.setPadding(0, dp(12), 0, act == null ? 0 : dp(16)); l.addView(t); if (act != null) l.addView(act); return l; }
    /** A row with a switch: it stays where it is while it is turned. */
    void toggleRow(LinearLayout into, String icon, String name, String detail, boolean on, java.util.function.Consumer<Boolean> set) { android.widget.Switch s = toggle(on); into.addView(row(icon, name, detail, s, v -> { s.setChecked(!s.isChecked()); set.accept(s.isChecked()); })); }
    android.widget.Switch toggle(boolean on) {
        android.widget.Switch s = new android.widget.Switch(a); s.setChecked(on); s.setClickable(false); s.setFocusable(false); int[][] st = { { android.R.attr.state_checked }, {} };
        s.setThumbTintList(new ColorStateList(st, new int[] { accent(), muted() })); s.setTrackTintList(new ColorStateList(st, new int[] { (accent() & 0x00FFFFFF) | 0x80000000, high() })); s.setPadding(0, 0, dp(6), 0); return s;
    }
    /** A sheet at the bottom of the screen: its title over `body`, scrolled when it is long. */
    Dialog sheet(String title, View body, View foot) {
        LinearLayout box = col(); box.setBackground(shape(bg(), 28)); box.setPadding(dp(12), dp(10), dp(12), dp(14)); box.setLayoutDirection(rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        View grip = new View(a); grip.setBackground(shape(high(), 2)); LinearLayout.LayoutParams gp = lp(dp(32), dp(4)); gp.gravity = Gravity.CENTER_HORIZONTAL; gp.bottomMargin = dp(8); box.addView(grip, gp);
        if (title != null) { TextView t = text(title, 20, fg(), true); t.setPadding(dp(12), dp(2), dp(12), dp(8)); box.addView(t); }
        final int max = (int) (a.getResources().getDisplayMetrics().heightPixels * .62f);
        ScrollView sv = new ScrollView(a) { @Override protected void onMeasure(int w, int h) { super.onMeasure(w, View.MeasureSpec.makeMeasureSpec(max, View.MeasureSpec.AT_MOST)); } }; sv.addView(body, new ViewGroup.LayoutParams(FULL, WRAP)); box.addView(sv, lp(FULL, WRAP));
        if (foot != null) { LinearLayout.LayoutParams fp = lp(FULL, WRAP); fp.topMargin = dp(8); box.addView(foot, fp); }
        android.widget.FrameLayout wrap = new android.widget.FrameLayout(a); wrap.setPadding(dp(6), 0, dp(6), dp(6)); wrap.addView(box);
        Dialog d = new Dialog(a); d.requestWindowFeature(Window.FEATURE_NO_TITLE); d.setContentView(wrap); d.setCanceledOnTouchOutside(true); wrap.setOnClickListener(v -> d.dismiss()); box.setClickable(true);
        Window win = d.getWindow(); if (win != null) { win.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT)); win.setGravity(Gravity.BOTTOM); win.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT); win.setDimAmount(.45f); win.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND); }
        return d;
    }
    /** Two or three of a kind side by side, each as wide as the others. */
    LinearLayout pair(View... vs) { LinearLayout l = line(); for (int i = 0; i < vs.length; i++) { LinearLayout.LayoutParams p = lp(0, FULL); p.weight = 1; if (i > 0) p.setMarginStart(dp(8)); l.addView(vs[i], p); } return l; }

    static String human(long b) { if (b < 1024) return b + " B"; double v = b / 1024.0; String[] u = { "KB", "MB", "GB" }; int i = 0; while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; } return String.format(Locale.US, v >= 100 ? "%.0f %s" : "%.1f %s", v, u[i]); }

    /** An icon drawn from its path (24 × 24, the page's own set: src/ui/icons.ts); back and forward turned for right to left. */
    final class Icon extends Drawable {
        private final Path path; private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); private final int size; private final boolean flip; String badge = "";
        Icon(String name, int color, int size) {
            this.size = size; flip = rtl && ("back".equals(name) || "forward".equals(name)); Path q; try { q = androidx.core.graphics.PathParser.createPathFromPathData(d(name)); } catch (Throwable e) { q = new Path(); } path = q == null ? new Path() : q;
            p.setStyle("marked".equals(name) ? Paint.Style.FILL_AND_STROKE : Paint.Style.STROKE); p.setStrokeWidth("menu".equals(name) ? 3 : 2); p.setStrokeCap(Paint.Cap.ROUND); p.setStrokeJoin(Paint.Join.ROUND); p.setColor(color);
        }
        @Override public void draw(Canvas c) {
            android.graphics.Rect b = getBounds(); float k = Math.min(b.width(), b.height()) / 24f; int s = c.save(); c.translate(b.centerX() - 12 * k, b.centerY() - 12 * k); c.scale(k, k); if (flip) c.scale(-1, 1, 12, 12); c.drawPath(path, p); c.restoreToCount(s);
            if (!badge.isEmpty()) { Paint t = new Paint(Paint.ANTI_ALIAS_FLAG); t.setTextSize(9 * k); t.setTypeface(Typeface.DEFAULT_BOLD); float w = Math.max(11 * k, t.measureText(badge) + 5 * k); float x = b.centerX() + 6 * k, y = b.centerY() - 9 * k; t.setColor(accent()); c.drawRoundRect(x - w / 2, y - 5.5f * k, x + w / 2, y + 5.5f * k, 6 * k, 6 * k, t); t.setColor(onAccent()); t.setTextAlign(Paint.Align.CENTER); c.drawText(badge, x, y + 3.2f * k, t); }
        }
        @Override public int getIntrinsicWidth() { return size; }
        @Override public int getIntrinsicHeight() { return size; }
        @Override public void setAlpha(int v) { p.setAlpha(v); invalidateSelf(); }
        @Override public void setColorFilter(ColorFilter f) { p.setColorFilter(f); }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }
    /** A site's first letter in a rounded square, where it has no icon. */
    final class Letter extends Drawable {
        private final String ch; private final int size; private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        Letter(String host, int size) { String s = KtWebRules.siteOf(host); this.size = size; ch = s.isEmpty() ? "" : new String(Character.toChars(s.codePointAt(0))).toUpperCase(Locale.ROOT); }
        @Override public void draw(Canvas c) {
            android.graphics.Rect b = getBounds(); float w = Math.min(b.width(), b.height()), x = b.centerX() - w / 2, y = b.centerY() - w / 2; p.setColor(high()); c.drawRoundRect(x, y, x + w, y + w, w * .28f, w * .28f, p);
            p.setColor(accent()); p.setTypeface(Typeface.DEFAULT_BOLD); p.setTextAlign(Paint.Align.CENTER); p.setTextSize(w * .5f); if (ch.isEmpty()) return; android.graphics.Rect t = new android.graphics.Rect(); p.getTextBounds(ch, 0, ch.length(), t); c.drawText(ch, b.centerX(), b.centerY() - t.exactCenterY(), p);
        }
        @Override public int getIntrinsicWidth() { return size; }
        @Override public int getIntrinsicHeight() { return size; }
        @Override public void setAlpha(int v) { p.setAlpha(v); }
        @Override public void setColorFilter(ColorFilter f) { p.setColorFilter(f); }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }
    private static String d(String name) {
        switch (name) {
            case "back": return "M15 18l-6-6 6-6"; case "forward": return "M9 18l6-6-6-6"; case "close": return "M18 6L6 18M6 6l12 12"; case "plus": return "M12 5v14M5 12h14";
            case "reload": return "M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6"; case "menu": return "M12 5h.01M12 12h.01M12 19h.01"; case "up": return "M6 15l6-6 6 6"; case "down": return "M6 9l6 6 6-6";
            case "bookmark": case "marked": return "M6 4h12v16l-6-4-6 4z"; case "globe": return "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18";
            case "private": return "M3 3l18 18M10.6 5.1A10 10 0 0 1 22 12a13 13 0 0 1-2.2 3.2M6.6 6.6A13 13 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2";
            case "search": return "M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0M21 21l-4.3-4.3"; case "clock": return "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3 2"; case "shield": return "M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6z";
            case "copy": return "M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-1-1.7V5a2 2 0 0 1 2-2h9.3A2 2 0 0 1 16 4"; case "share": return "M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6";
            case "external": return "M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"; case "desktop": return "M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 20h8M12 16v4";
            case "download": return "M12 4v11M7 11l5 5 5-5M5 20h14"; case "sites": return "M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0"; case "trash": return "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"; case "tabs": return "M8 4h11a1 1 0 0 1 1 1v11M5 8h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z";
            case "lock": return "M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM8 11V7a4 4 0 0 1 8 0v4"; case "info": return "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 11v5M12 8h.01"; case "minus": return "M5 12h14";
            case "folder": return "M3 6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"; case "edit": return "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"; case "size": return "M3 19l5-13 5 13M4.8 15h6.4M14 19l3.5-9 3.5 9M15.2 16h4.6";
            case "paste": return "M9 4h6v3H9zM9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3"; case "into": return "M17 17L7 7M7 15V7h8"; case "low": return "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 15h16";
            case "image": return "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 16l5-5 4 4 3-3 6 6M15.5 9h.01"; case "done": return "M5 13l4 4L19 7"; case "none": return "M0 0"; case "camera": return "M4 7h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM15 11l6-3v8l-6-3"; case "cookie": return "M12 3a9 9 0 1 0 9 9a4 4 0 0 1-5-4a4 4 0 0 1-4-5M9 10h.01M8 15h.01M14 15h.01";
            default: return "M12 12h.01";
        }
    }
}
