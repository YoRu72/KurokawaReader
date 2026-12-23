package android.graphics;

import android.text.Spanned;
import android.text.TextPaint;
import android.text.style.MetricAffectingSpan;
import java.awt.font.LineBreakMeasurer;
import java.awt.font.TextAttribute;
import java.awt.font.TextLayout;
import java.awt.geom.AffineTransform;
import java.text.AttributedString;
import java.util.ArrayList;
import java.util.List;

/** Text broken into lines of a width, for {@link android.text.StaticLayout}. Not one of Android's classes. */
public final class TextBlock {
    private final List<TextLayout> lines = new ArrayList<>();
    private final List<Float> baselines = new ArrayList<>();
    private final int width;
    private final float height;

    public TextBlock(CharSequence source, TextPaint paint, int width, float times, float plus) {
        this.width = width;
        String text = source.toString();
        float y = 0;
        for (int start = 0; start <= text.length(); ) {
            int end = text.indexOf('\n', start);
            if (end < 0) end = text.length();
            // An empty line is as high as one with a letter.
            String part = end == start ? " " : text.substring(start, end);
            AttributedString a = new AttributedString(part);
            a.addAttribute(TextAttribute.FONT, ((Paint) paint).font(part));
            if (source instanceof Spanned && end > start) for (MetricAffectingSpan s : ((Spanned) source).getSpans(start, end, MetricAffectingSpan.class)) {
                int from = Math.max(start, ((Spanned) source).getSpanStart(s)), to = Math.min(end, ((Spanned) source).getSpanEnd(s));
                TextPaint p = new TextPaint(paint);
                s.updateMeasureState(p);
                if (to > from) a.addAttribute(TextAttribute.FONT, ((Paint) p).font(text.substring(from, to)), from - start, to - start);
            }
            LineBreakMeasurer m = new LineBreakMeasurer(a.getIterator(), Paint.TEXT);
            while (m.getPosition() < part.length()) {
                TextLayout l = m.nextLayout(Math.max(1, width));
                lines.add(l);
                baselines.add(y + l.getAscent());
                y += (l.getAscent() + l.getDescent() + l.getLeading()) * times + plus;
            }
            start = end + 1;
        }
        height = y;
    }

    public int height() { return (int) Math.ceil(height); }
    public int lines() { return lines.size(); }

    /** {@code align}: 0 where the text starts, 1 in the middle, 2 at its other end. */
    public void draw(Canvas canvas, Paint paint, int align) {
        for (int i = 0; i < lines.size(); i++) {
            TextLayout l = lines.get(i);
            float free = width - l.getAdvance();
            boolean right = align == 0 ? !l.isLeftToRight() : l.isLeftToRight();
            canvas.shape(l.getOutline(AffineTransform.getTranslateInstance(align == 1 ? free / 2 : right ? free : 0, baselines.get(i))), paint);
        }
    }
}
