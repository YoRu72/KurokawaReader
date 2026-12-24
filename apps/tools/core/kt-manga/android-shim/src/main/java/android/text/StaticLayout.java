package android.text;

import android.graphics.Canvas;
import android.graphics.TextBlock;

public class StaticLayout extends Layout {
    private final TextBlock block;
    private final TextPaint paint;
    private final Alignment align;

    public StaticLayout(CharSequence source, TextPaint paint, int width, Alignment align, float spacingMult, float spacingAdd, boolean includePad) {
        this.paint = paint;
        this.align = align;
        block = new TextBlock(source, paint, width, spacingMult, spacingAdd);
    }

    @Override public int getLineCount() { return block.lines(); }
    @Override public int getHeight() { return block.height(); }
    @Override public void draw(Canvas canvas) { block.draw(canvas, paint, align == Alignment.ALIGN_CENTER ? 1 : align == Alignment.ALIGN_OPPOSITE ? 2 : 0); }

    public static final class Builder {
        private final CharSequence source;
        private final TextPaint paint;
        private final int width;
        private Alignment align = Alignment.ALIGN_NORMAL;
        private float plus, times = 1;

        private Builder(CharSequence source, TextPaint paint, int width) { this.source = source; this.paint = paint; this.width = width; }

        public static Builder obtain(CharSequence source, int start, int end, TextPaint paint, int width) {
            return new Builder(start == 0 && end == source.length() ? source : source.subSequence(start, end), paint, width);
        }

        public Builder setAlignment(Alignment align) { this.align = align; return this; }
        public Builder setLineSpacing(float add, float mult) { plus = add; times = mult; return this; }
        /** Where a line breaks is Java's own choice: at words. */
        public Builder setBreakStrategy(int strategy) { return this; }
        public Builder setHyphenationFrequency(int frequency) { return this; }
        public Builder setIncludePad(boolean pad) { return this; }
        public StaticLayout build() { return new StaticLayout(source, paint, width, align, times, plus, true); }
    }
}
