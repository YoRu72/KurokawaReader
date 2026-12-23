package android.graphics;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Iterator;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

/** Reads JPEG, PNG, GIF, BMP and WebP, with whatever readers the program brings. What cannot be read is null, as on a phone. */
public class BitmapFactory {
    public static class Options {
        public boolean inJustDecodeBounds, inMutable, inScaled = true, inPremultiplied = true;
        public int inSampleSize, inDensity, inTargetDensity;
        public Bitmap.Config inPreferredConfig = Bitmap.Config.ARGB_8888;
        public Bitmap inBitmap;
        public int outWidth = -1, outHeight = -1;
        public String outMimeType;
    }

    public static Bitmap decodeStream(InputStream in) { return decodeStream(in, null, null); }

    public static Bitmap decodeStream(InputStream in, Rect padding, Options options) {
        if (in == null) return null;
        try (ImageInputStream from = ImageIO.createImageInputStream(in)) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(from);
            while (readers.hasNext()) {
                ImageReader r = readers.next();
                from.mark();
                try {
                    r.setInput(from, true, true);
                    if (options != null) {
                        options.outWidth = r.getWidth(0); options.outHeight = r.getHeight(0);
                        String[] types = r.getOriginatingProvider() == null ? null : r.getOriginatingProvider().getMIMETypes();
                        options.outMimeType = types == null || types.length == 0 ? null : types[0];
                        if (options.inJustDecodeBounds) return null;
                    }
                    if ((long) r.getWidth(0) * r.getHeight(0) > 200_000_000L) return null;
                    BufferedImage i = r.read(0);
                    return i == null ? null : Bitmap.of(i);
                } catch (IOException | RuntimeException e) {
                    android.util.Log.w("BitmapFactory", "not read by " + r.getClass().getSimpleName(), e);
                    from.reset();
                } finally { r.dispose(); }
            }
        } catch (IOException e) { android.util.Log.w("BitmapFactory", "not read", e); }
        return null;
    }

    public static Bitmap decodeByteArray(byte[] data, int offset, int length) { return decodeByteArray(data, offset, length, null); }

    public static Bitmap decodeByteArray(byte[] data, int offset, int length, Options options) {
        return decodeStream(new ByteArrayInputStream(data, offset, length), null, options);
    }

    public static Bitmap decodeFile(String path) {
        try (InputStream in = java.nio.file.Files.newInputStream(new File(path).toPath())) { return decodeStream(in); } catch (IOException e) { return null; }
    }
}
