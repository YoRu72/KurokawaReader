package android.graphics.drawable;

import android.graphics.Canvas;
import android.graphics.ColorFilter;

/** Never drawn here. */
public abstract class Drawable {
    public abstract void draw(Canvas canvas);
    public abstract void setAlpha(int alpha);
    public abstract void setColorFilter(ColorFilter filter);
    public abstract int getOpacity();
    public int getIntrinsicWidth() { return -1; }
    public int getIntrinsicHeight() { return -1; }
    public final android.graphics.Rect getBounds() { return new android.graphics.Rect(); }
    public void invalidateSelf() {}
}
