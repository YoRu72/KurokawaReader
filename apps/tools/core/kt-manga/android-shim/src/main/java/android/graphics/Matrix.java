package android.graphics;

import java.awt.geom.AffineTransform;

/** Without perspective. */
public class Matrix {
    final AffineTransform at = new AffineTransform();

    public Matrix() {}

    private boolean post(AffineTransform t) { at.preConcatenate(t); return true; }

    public void reset() { at.setToIdentity(); }
    public boolean postTranslate(float dx, float dy) { return post(AffineTransform.getTranslateInstance(dx, dy)); }
    public boolean postScale(float sx, float sy) { return post(AffineTransform.getScaleInstance(sx, sy)); }
    public boolean postRotate(float degrees) { return post(AffineTransform.getRotateInstance(Math.toRadians(degrees))); }
    public boolean postRotate(float degrees, float px, float py) { return post(AffineTransform.getRotateInstance(Math.toRadians(degrees), px, py)); }

    public boolean postScale(float sx, float sy, float px, float py) {
        AffineTransform t = AffineTransform.getTranslateInstance(px, py);
        t.scale(sx, sy);
        t.translate(-px, -py);
        return post(t);
    }

    public boolean preTranslate(float dx, float dy) { at.translate(dx, dy); return true; }
    public boolean preScale(float sx, float sy) { at.scale(sx, sy); return true; }
    public void setScale(float sx, float sy) { at.setToScale(sx, sy); }
    public void setTranslate(float dx, float dy) { at.setToTranslation(dx, dy); }
}
