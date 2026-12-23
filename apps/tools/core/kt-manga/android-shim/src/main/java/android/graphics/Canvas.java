package android.graphics;

import java.awt.AlphaComposite;
import java.awt.BasicStroke;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.font.TextLayout;
import java.awt.geom.AffineTransform;
import java.awt.geom.Ellipse2D;
import java.awt.geom.Line2D;
import java.awt.geom.Rectangle2D;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.util.ArrayDeque;

/** Draws on a {@link Bitmap}. A piece moved without scaling is copied exactly. */
public class Canvas {
    private final Bitmap bitmap;
    private final Graphics2D g;
    private final ArrayDeque<Object[]> kept = new ArrayDeque<>();

    public Canvas(Bitmap bitmap) {
        this.bitmap = bitmap;
        g = bitmap.image().createGraphics();
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
    }

    public int getWidth() { return bitmap.getWidth(); }
    public int getHeight() { return bitmap.getHeight(); }

    // ---- where

    public int save() { kept.push(new Object[] { g.getTransform(), g.getClip() }); return kept.size(); }

    public void restore() {
        if (kept.isEmpty()) throw new IllegalStateException("Underflow in restore - more restores than saves");
        Object[] was = kept.pop();
        g.setTransform((AffineTransform) was[0]);
        g.setClip((Shape) was[1]);
    }

    public int getSaveCount() { return kept.size() + 1; }
    public void restoreToCount(int count) { while (kept.size() >= Math.max(1, count)) restore(); }

    public void translate(float dx, float dy) { g.translate(dx, dy); }
    public void scale(float sx, float sy) { g.scale(sx, sy); }
    public final void scale(float sx, float sy, float px, float py) { g.translate(px, py); g.scale(sx, sy); g.translate(-px, -py); }
    public void rotate(float degrees) { g.rotate(Math.toRadians(degrees)); }
    public final void rotate(float degrees, float px, float py) { g.rotate(Math.toRadians(degrees), px, py); }
    public void concat(Matrix m) { g.transform(m.at); }

    public boolean clipRect(float left, float top, float right, float bottom) { g.clip(new Rectangle2D.Float(left, top, right - left, bottom - top)); return true; }
    public boolean clipRect(int left, int top, int right, int bottom) { return clipRect((float) left, (float) top, (float) right, (float) bottom); }
    public boolean clipRect(Rect r) { return clipRect(r.left, r.top, r.right, r.bottom); }

    // ---- pictures

    public void drawBitmap(Bitmap b, float left, float top, Paint paint) {
        BufferedImage i = b.image();
        draw(i, 0, 0, i.getWidth(), i.getHeight(), left, top, left + i.getWidth(), top + i.getHeight(), paint);
    }

    public void drawBitmap(Bitmap b, Rect src, Rect dst, Paint paint) {
        BufferedImage i = b.image();
        draw(i, src == null ? 0 : src.left, src == null ? 0 : src.top, src == null ? i.getWidth() : src.right, src == null ? i.getHeight() : src.bottom, dst.left, dst.top, dst.right, dst.bottom, paint);
    }

    public void drawBitmap(Bitmap b, Rect src, RectF dst, Paint paint) {
        BufferedImage i = b.image();
        draw(i, src == null ? 0 : src.left, src == null ? 0 : src.top, src == null ? i.getWidth() : src.right, src == null ? i.getHeight() : src.bottom, dst.left, dst.top, dst.right, dst.bottom, paint);
    }

    public void drawBitmap(Bitmap b, Matrix m, Paint paint) {
        AffineTransform was = g.getTransform();
        g.transform(m.at);
        drawBitmap(b, 0f, 0f, paint);
        g.setTransform(was);
    }

    private void draw(BufferedImage i, int sx1, int sy1, int sx2, int sy2, float x1, float y1, float x2, float y2, Paint paint) {
        begin(paint);
        // The part outside the picture is nothing, and the place on the canvas shrinks with it, as on a phone.
        int cx1 = Math.max(0, sx1), cy1 = Math.max(0, sy1), cx2 = Math.min(i.getWidth(), sx2), cy2 = Math.min(i.getHeight(), sy2);
        if (cx2 <= cx1 || cy2 <= cy1 || x2 <= x1 || y2 <= y1) return;
        float kx = (x2 - x1) / (sx2 - sx1), ky = (y2 - y1) / (sy2 - sy1);
        float ax1 = x1 + (cx1 - sx1) * kx, ay1 = y1 + (cy1 - sy1) * ky, ax2 = x2 - (sx2 - cx2) * kx, ay2 = y2 - (sy2 - cy2) * ky;
        BufferedImage from = i;
        if (paint != null && paint.filter instanceof ColorMatrixColorFilter) { from = ((ColorMatrixColorFilter) paint.filter).apply(i.getSubimage(cx1, cy1, cx2 - cx1, cy2 - cy1)); cx2 -= cx1; cy2 -= cy1; cx1 = cy1 = 0; }
        AffineTransform t = g.getTransform();
        boolean whole = ax1 == Math.rint(ax1) && ay1 == Math.rint(ay1) && ax2 == Math.rint(ax2) && ay2 == Math.rint(ay2);
        boolean same = Math.abs(ax2 - ax1 - (cx2 - cx1)) < 0.01 && Math.abs(ay2 - ay1 - (cy2 - cy1)) < 0.01;
        if (whole || (same && t.getScaleX() == 1 && t.getScaleY() == 1 && t.getShearX() == 0 && t.getShearY() == 0)) {
            int rx = Math.round(ax1), ry = Math.round(ay1);
            g.drawImage(from, rx, ry, same ? rx + cx2 - cx1 : Math.round(ax2), same ? ry + cy2 - cy1 : Math.round(ay2), cx1, cy1, cx2, cy2, null);
            return;
        }
        AffineTransform at = AffineTransform.getTranslateInstance(ax1, ay1);
        at.scale((ax2 - ax1) / (cx2 - cx1), (ay2 - ay1) / (cy2 - cy1));
        g.drawImage(from.getSubimage(cx1, cy1, cx2 - cx1, cy2 - cy1), at, null);
    }

    // ---- shapes and text

    private void begin(Paint p) {
        g.setComposite(p == null || p.getAlpha() == 255 ? AlphaComposite.SrcOver : AlphaComposite.getInstance(AlphaComposite.SRC_OVER, p.getAlpha() / 255f));
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, p != null && p.isAntiAlias() ? RenderingHints.VALUE_ANTIALIAS_ON : RenderingHints.VALUE_ANTIALIAS_OFF);
        if (p == null) return;
        g.setColor(new java.awt.Color(p.getColor() & 0xffffff));
        g.setStroke(new BasicStroke(Math.max(0f, p.getStrokeWidth()), p.cap.awt, p.join.awt, Math.max(1f, p.getStrokeMiter())));
    }

    void shape(Shape s, Paint p) {
        begin(p);
        if (p.getStyle() != Paint.Style.STROKE) g.fill(s);
        if (p.getStyle() != Paint.Style.FILL) g.draw(s);
    }

    public void drawColor(int color) {
        g.setComposite(AlphaComposite.SrcOver);
        AffineTransform t = g.getTransform();
        g.setTransform(new AffineTransform());
        g.setColor(new java.awt.Color(color, true));
        g.fillRect(0, 0, getWidth(), getHeight());
        g.setTransform(t);
    }

    public void drawRect(float left, float top, float right, float bottom, Paint p) { shape(new Rectangle2D.Float(left, top, right - left, bottom - top), p); }
    public void drawRect(Rect r, Paint p) { drawRect(r.left, r.top, r.right, r.bottom, p); }
    public void drawRect(RectF r, Paint p) { drawRect(r.left, r.top, r.right, r.bottom, p); }
    public void drawRoundRect(RectF r, float rx, float ry, Paint p) { shape(new RoundRectangle2D.Float(r.left, r.top, r.right - r.left, r.bottom - r.top, 2 * rx, 2 * ry), p); }
    public void drawCircle(float x, float y, float radius, Paint p) { shape(new Ellipse2D.Float(x - radius, y - radius, 2 * radius, 2 * radius), p); }
    public void drawLine(float x1, float y1, float x2, float y2, Paint p) { begin(p); g.draw(new Line2D.Float(x1, y1, x2, y2)); }
    public void drawPath(Path path, Paint p) { shape(path.at, p); }

    public void drawText(String text, float x, float y, Paint p) {
        if (text.isEmpty()) return;
        TextLayout l = new TextLayout(text, p.font(text), g.getFontRenderContext());
        float w = l.getAdvance();
        shape(l.getOutline(AffineTransform.getTranslateInstance(p.getTextAlign() == Paint.Align.RIGHT ? x - w : p.getTextAlign() == Paint.Align.CENTER ? x - w / 2 : x, y)), p);
    }
}
