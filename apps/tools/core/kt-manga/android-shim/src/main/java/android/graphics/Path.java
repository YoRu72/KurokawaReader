package android.graphics;

import java.awt.geom.Path2D;

public class Path {
    final Path2D.Float at = new Path2D.Float();

    public void moveTo(float x, float y) { at.moveTo(x, y); }
    public void lineTo(float x, float y) { at.lineTo(x, y); }
    public void quadTo(float x1, float y1, float x2, float y2) { at.quadTo(x1, y1, x2, y2); }
    public void cubicTo(float x1, float y1, float x2, float y2, float x3, float y3) { at.curveTo(x1, y1, x2, y2, x3, y3); }
    public void close() { at.closePath(); }
    public void reset() { at.reset(); }
}
