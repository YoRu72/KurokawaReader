package android.graphics;

import java.awt.Font;
import java.awt.FontFormatException;
import java.io.File;
import java.io.IOException;

public class Typeface {
    public static final int NORMAL = 0, BOLD = 1, ITALIC = 2, BOLD_ITALIC = 3;

    // The names stand for whatever the machine has, and cover its languages; there is no other in every system.
    public static final Typeface DEFAULT = new Typeface(new Font(Font.SANS_SERIF, Font.PLAIN, 12)), DEFAULT_BOLD = new Typeface(new Font(Font.SANS_SERIF, Font.BOLD, 12)),
        SANS_SERIF = DEFAULT, SERIF = new Typeface(new Font(Font.SERIF, Font.PLAIN, 12)), MONOSPACE = new Typeface(new Font(Font.MONOSPACED, Font.PLAIN, 12));

    private final Font font;

    private Typeface(Font font) { this.font = font; }

    public static Typeface create(Typeface from, int style) { return new Typeface((from == null ? DEFAULT : from).font.deriveFont(style)); }
    public static Typeface create(String family, int style) { return create("serif".equals(family) ? SERIF : "monospace".equals(family) ? MONOSPACE : SANS_SERIF, style); }

    public static Typeface createFromFile(File file) {
        try { return new Typeface(Font.createFont(Font.TRUETYPE_FONT, file)); } catch (FontFormatException | IOException e) { throw new RuntimeException("Font asset not found " + file, e); }
    }

    public static Typeface createFromFile(String path) { return createFromFile(new File(path)); }

    public int getStyle() { return font.getStyle(); }
    public final boolean isBold() { return font.isBold(); }

    Font font(float size, String text) {
        Font f = font;
        if (text != null && f.canDisplayUpTo(text) >= 0 && DEFAULT.font.canDisplayUpTo(text) < 0) f = DEFAULT.font.deriveFont(f.getStyle());
        return f.deriveFont(size);
    }
}
