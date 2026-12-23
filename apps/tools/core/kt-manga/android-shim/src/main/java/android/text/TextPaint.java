package android.text;

import android.graphics.Paint;

public class TextPaint extends Paint {
    public int bgColor, linkColor;
    public float density = 1;

    public TextPaint() {}
    public TextPaint(int flags) { super(flags); }
    public TextPaint(Paint p) { super(p); if (p instanceof TextPaint) { bgColor = ((TextPaint) p).bgColor; linkColor = ((TextPaint) p).linkColor; } }

    public void set(TextPaint p) { super.set(p); bgColor = p.bgColor; linkColor = p.linkColor; density = p.density; }
}
