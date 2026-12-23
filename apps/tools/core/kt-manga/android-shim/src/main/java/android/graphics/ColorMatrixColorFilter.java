package android.graphics;

import java.awt.image.BufferedImage;

public class ColorMatrixColorFilter extends ColorFilter {
    private final float[] m;

    public ColorMatrixColorFilter(ColorMatrix matrix) { this(matrix.m); }
    public ColorMatrixColorFilter(float[] array) { m = array.clone(); }

    BufferedImage apply(BufferedImage from) {
        int w = from.getWidth(), h = from.getHeight();
        BufferedImage to = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
        int[] row = new int[w];
        for (int y = 0; y < h; y++) {
            from.getRGB(0, y, w, 1, row, 0, w);
            for (int x = 0; x < w; x++) {
                int c = row[x], a = c >>> 24, r = c >> 16 & 255, g = c >> 8 & 255, b = c & 255;
                row[x] = one(15, r, g, b, a) << 24 | one(0, r, g, b, a) << 16 | one(5, r, g, b, a) << 8 | one(10, r, g, b, a);
            }
            to.setRGB(0, y, w, 1, row, 0, w);
        }
        return to;
    }

    private int one(int i, int r, int g, int b, int a) { return Math.max(0, Math.min(255, Math.round(m[i] * r + m[i + 1] * g + m[i + 2] * b + m[i + 3] * a + m[i + 4]))); }
}
