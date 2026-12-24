package android.graphics;

import java.awt.AlphaComposite;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.awt.image.ColorModel;
import java.awt.image.DataBufferInt;
import java.awt.image.Raster;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.Iterator;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;

/** A picture in memory: what sources put scrambled pages back together with. Always 8 bits a colour here. */
public final class Bitmap {
    public enum Config { ALPHA_8, RGB_565, ARGB_4444, ARGB_8888, RGBA_F16, HARDWARE }
    public enum CompressFormat { JPEG, PNG, WEBP, WEBP_LOSSY, WEBP_LOSSLESS }

    /** More than any page has: a broken size must not take all memory with it. */
    private static final long MOST = 200_000_000L;

    static { ImageIO.setUseCache(false); }

    private BufferedImage image;
    private final Config config;

    private Bitmap(BufferedImage image, Config config) { this.image = image; this.config = config; }

    BufferedImage image() {
        if (image == null) throw new IllegalStateException("Can't use a recycled bitmap");
        return image;
    }

    private static BufferedImage room(int width, int height) {
        if (width <= 0 || height <= 0) throw new IllegalArgumentException("width and height must be > 0");
        if ((long) width * height > MOST) throw new IllegalArgumentException("the picture is too large: " + width + "x" + height);
        return new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
    }

    private static int[] ints(BufferedImage i) { return ((DataBufferInt) i.getRaster().getDataBuffer()).getData(); }

    /** From a decoded file, in whatever form its reader left it. */
    static Bitmap of(BufferedImage from) {
        if (from.getType() == BufferedImage.TYPE_INT_ARGB) return new Bitmap(from, Config.ARGB_8888);
        int w = from.getWidth(), h = from.getHeight();
        BufferedImage to = room(w, h);
        ColorModel m = from.getColorModel();
        if (m.getNumComponents() == 1 && !(m instanceof java.awt.image.IndexColorModel)) {
            // Java takes grey for linear light and would make every grey page lighter: the numbers are kept as they are.
            Raster r = from.getRaster();
            int[] row = new int[w], out = ints(to);
            int bits = Math.min(16, m.getComponentSize(0));
            for (int y = 0; y < h; y++) {
                r.getSamples(0, y, w, 1, 0, row);
                for (int x = 0; x < w; x++) { int g = bits == 8 ? row[x] : row[x] * 255 / ((1 << bits) - 1); out[y * w + x] = 0xff000000 | g << 16 | g << 8 | g; }
            }
        } else {
            Graphics2D g = to.createGraphics();
            g.setComposite(AlphaComposite.Src);
            g.drawImage(from, 0, 0, null);
            g.dispose();
        }
        return new Bitmap(to, Config.ARGB_8888);
    }

    public static Bitmap createBitmap(int width, int height, Config config) { return new Bitmap(room(width, height), config); }

    public static Bitmap createBitmap(int[] colors, int width, int height, Config config) {
        Bitmap b = createBitmap(width, height, config);
        System.arraycopy(colors, 0, ints(b.image), 0, width * height);
        return b;
    }

    public static Bitmap createBitmap(Bitmap source, int x, int y, int width, int height) {
        if (x < 0 || y < 0 || x + width > source.getWidth() || y + height > source.getHeight()) throw new IllegalArgumentException("outside the bitmap");
        Bitmap b = createBitmap(width, height, source.config);
        int[] from = ints(source.image()), to = ints(b.image);
        for (int i = 0; i < height; i++) System.arraycopy(from, (y + i) * source.getWidth() + x, to, i * width, width);
        return b;
    }

    public Bitmap copy(Config config, boolean mutable) {
        Bitmap b = createBitmap(this, 0, 0, getWidth(), getHeight());
        return new Bitmap(b.image, config);
    }

    public int getWidth() { return image().getWidth(); }
    public int getHeight() { return image().getHeight(); }
    public Config getConfig() { return config; }
    public boolean isMutable() { return true; }
    public boolean isRecycled() { return image == null; }
    public void recycle() { image = null; }

    public int getPixel(int x, int y) { return image().getRGB(x, y); }
    public void setPixel(int x, int y, int color) { image().setRGB(x, y, color); }
    public void eraseColor(int color) { Arrays.fill(ints(image()), color); }

    public void getPixels(int[] pixels, int offset, int stride, int x, int y, int width, int height) { copy(pixels, offset, stride, x, y, width, height, false); }
    public void setPixels(int[] pixels, int offset, int stride, int x, int y, int width, int height) { copy(pixels, offset, stride, x, y, width, height, true); }

    private void copy(int[] p, int offset, int stride, int x, int y, int width, int height, boolean in) {
        int w = getWidth();
        if (x < 0 || y < 0 || width < 0 || height < 0 || x + width > w || y + height > getHeight()) throw new IllegalArgumentException("outside the bitmap");
        int[] own = ints(image());
        for (int i = 0; i < height; i++) {
            if (in) System.arraycopy(p, offset + i * stride, own, (y + i) * w + x, width);
            else System.arraycopy(own, (y + i) * w + x, p, offset + i * stride, width);
        }
    }

    /** Red, green, blue, alpha: a byte each, or a half float each for the wide kind. */
    public void copyPixelsFromBuffer(Buffer from) {
        if (!(from instanceof ByteBuffer)) throw new IllegalArgumentException("a buffer of bytes");
        ByteBuffer b = ((ByteBuffer) from).order(ByteOrder.nativeOrder());
        int[] own = ints(image());
        boolean wide = config == Config.RGBA_F16;
        if (b.remaining() < own.length * (wide ? 8L : 4L)) throw new RuntimeException("Buffer not large enough for pixels");
        for (int i = 0; i < own.length; i++) {
            int r = wide ? half(b.getShort()) : b.get() & 255, g = wide ? half(b.getShort()) : b.get() & 255, l = wide ? half(b.getShort()) : b.get() & 255, a = wide ? half(b.getShort()) : b.get() & 255;
            own[i] = a << 24 | r << 16 | g << 8 | l;
        }
    }

    private static int half(short s) {
        int e = s >> 10 & 31, m = s & 1023;
        float f = e == 0 ? m * 0x1p-24f : (1024 + m) * (float) Math.pow(2, e - 25);
        return s < 0 ? 0 : Math.min(255, Math.round(f * 255));
    }

    public boolean compress(CompressFormat format, int quality, OutputStream out) {
        BufferedImage i = image();
        boolean clear = false;
        if (format != CompressFormat.JPEG && format != CompressFormat.PNG) for (int p : ints(i)) if (p >>> 24 != 255) { clear = true; break; }
        // There is nothing here that writes WebP; whoever shows the picture looks at what it is, not at what was asked for.
        boolean png = format == CompressFormat.PNG || format == CompressFormat.WEBP_LOSSLESS || clear;
        try { if (png) png(i, out); else jpeg(i, quality, out); return true; } catch (IOException e) { return false; }
    }

    private static void png(BufferedImage i, OutputStream out) throws IOException { if (!ImageIO.write(i, "png", out)) throw new IOException("no writer"); }

    private static void jpeg(BufferedImage i, int quality, OutputStream out) throws IOException {
        BufferedImage flat = new BufferedImage(i.getWidth(), i.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g = flat.createGraphics();
        g.drawImage(i, 0, 0, null);
        g.dispose();
        Iterator<ImageWriter> all = ImageIO.getImageWritersByFormatName("jpeg");
        if (!all.hasNext()) throw new IOException("no writer");
        ImageWriter w = all.next();
        try (ImageOutputStream to = ImageIO.createImageOutputStream(out)) {
            ImageWriteParam p = w.getDefaultWriteParam();
            p.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            p.setCompressionQuality(Math.max(0, Math.min(100, quality)) / 100f);
            w.setOutput(to);
            w.write(null, new IIOImage(flat, null, null), p);
        } finally { w.dispose(); }
    }
}
