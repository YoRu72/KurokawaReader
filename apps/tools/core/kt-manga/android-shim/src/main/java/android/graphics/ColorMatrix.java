package android.graphics;

public class ColorMatrix {
    final float[] m = { 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0 };

    public ColorMatrix() {}
    public ColorMatrix(float[] src) { set(src); }

    public void set(float[] src) { System.arraycopy(src, 0, m, 0, 20); }
    public final float[] getArray() { return m; }
}
