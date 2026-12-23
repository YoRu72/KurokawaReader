package android.graphics;

import java.awt.BasicStroke;
import java.awt.Font;
import java.awt.font.FontRenderContext;
import java.awt.font.LineMetrics;
import java.awt.font.TextAttribute;
import java.util.Collections;

public class Paint {
    public static final int ANTI_ALIAS_FLAG = 1, FILTER_BITMAP_FLAG = 2, DITHER_FLAG = 4;

    public enum Style { FILL, STROKE, FILL_AND_STROKE }
    public enum Align { LEFT, CENTER, RIGHT }
    public enum Cap { BUTT(BasicStroke.CAP_BUTT), ROUND(BasicStroke.CAP_ROUND), SQUARE(BasicStroke.CAP_SQUARE); final int awt; Cap(int awt) { this.awt = awt; } }
    public enum Join { MITER(BasicStroke.JOIN_MITER), ROUND(BasicStroke.JOIN_ROUND), BEVEL(BasicStroke.JOIN_BEVEL); final int awt; Join(int awt) { this.awt = awt; } }
    public static class FontMetrics { public float top, ascent, descent, bottom, leading; }

    static final FontRenderContext TEXT = new FontRenderContext(null, true, true);

    private int color = 0xff000000, flags;
    private float stroke, miter = 4, size = 12, scaleX = 1, spacing;
    private Style style = Style.FILL;
    private Align align = Align.LEFT;
    private Typeface face = Typeface.DEFAULT;
    Cap cap = Cap.BUTT;
    Join join = Join.MITER;
    ColorFilter filter;

    public Paint() {}
    public Paint(int flags) { this.flags = flags; }
    public Paint(Paint p) { set(p); }

    public void set(Paint p) {
        color = p.color; flags = p.flags; stroke = p.stroke; miter = p.miter; size = p.size; scaleX = p.scaleX; spacing = p.spacing;
        style = p.style; align = p.align; face = p.face; cap = p.cap; join = p.join; filter = p.filter;
    }

    public int getColor() { return color; }
    public void setColor(int color) { this.color = color; }
    public int getAlpha() { return color >>> 24; }
    public void setAlpha(int a) { color = color & 0xffffff | a << 24; }
    public void setARGB(int a, int r, int g, int b) { color = Color.argb(a, r, g, b); }
    public final boolean isAntiAlias() { return (flags & ANTI_ALIAS_FLAG) != 0; }
    public void setAntiAlias(boolean on) { flags = on ? flags | ANTI_ALIAS_FLAG : flags & ~ANTI_ALIAS_FLAG; }
    public void setFilterBitmap(boolean on) { flags = on ? flags | FILTER_BITMAP_FLAG : flags & ~FILTER_BITMAP_FLAG; }
    public int getFlags() { return flags; }
    public void setFlags(int flags) { this.flags = flags; }
    public Style getStyle() { return style; }
    public void setStyle(Style style) { this.style = style; }
    public float getStrokeWidth() { return stroke; }
    public void setStrokeWidth(float width) { stroke = width; }
    public float getStrokeMiter() { return miter; }
    public void setStrokeMiter(float miter) { this.miter = miter; }
    public void setStrokeCap(Cap cap) { this.cap = cap; }
    public void setStrokeJoin(Join join) { this.join = join; }
    public ColorFilter getColorFilter() { return filter; }
    public ColorFilter setColorFilter(ColorFilter filter) { return this.filter = filter; }

    public float getTextSize() { return size; }
    public void setTextSize(float size) { if (size > 0) this.size = size; }
    public float getTextScaleX() { return scaleX; }
    public void setTextScaleX(float x) { scaleX = x; }
    public float getLetterSpacing() { return spacing; }
    public void setLetterSpacing(float em) { spacing = em; }
    public Align getTextAlign() { return align; }
    public void setTextAlign(Align align) { this.align = align; }
    public Typeface getTypeface() { return face; }
    public Typeface setTypeface(Typeface face) { return this.face = face == null ? Typeface.DEFAULT : face; }

    /** The chosen font, or the machine's own when it has none of the letters. */
    java.awt.Font font(String text) {
        Font f = face.font(size, text);
        if (scaleX != 1) f = f.deriveFont(Collections.singletonMap(TextAttribute.WIDTH, scaleX));
        if (spacing != 0) f = f.deriveFont(Collections.singletonMap(TextAttribute.TRACKING, spacing));
        return f;
    }

    public float measureText(String text) { return text.isEmpty() ? 0 : (float) font(text).getStringBounds(text, TEXT).getWidth(); }
    public boolean hasGlyph(String s) { return !s.isEmpty() && face.font(size, null).canDisplayUpTo(s) < 0; }

    public FontMetrics getFontMetrics() {
        LineMetrics l = font("Xg").getLineMetrics("Xg", TEXT);
        FontMetrics m = new FontMetrics();
        m.ascent = m.top = -l.getAscent();
        m.descent = m.bottom = l.getDescent();
        m.leading = l.getLeading();
        return m;
    }

    public float ascent() { return getFontMetrics().ascent; }
    public float descent() { return getFontMetrics().descent; }
    public float getFontSpacing() { FontMetrics m = getFontMetrics(); return m.descent - m.ascent + m.leading; }

    public void getTextBounds(String text, int start, int end, Rect bounds) {
        String t = text.substring(start, end);
        if (t.isEmpty()) { bounds.set(0, 0, 0, 0); return; }
        java.awt.Rectangle r = font(t).createGlyphVector(TEXT, t).getVisualBounds().getBounds();
        bounds.set(r.x, r.y, r.x + r.width, r.y + r.height);
    }
}
