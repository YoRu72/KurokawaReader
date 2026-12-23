package android.view;

import android.content.Context;

/** Something on a screen, of which there is none: a source can describe one, and nobody sees it. */
public class View {
    public interface OnClickListener { void onClick(View v); }

    private final Context context;

    public View(Context context) { this.context = context; }

    public final Context getContext() { return context; }
    public final <T extends View> T findViewById(int id) { return null; }
    public final ViewParent getParent() { return null; }
    public View getRootView() { return this; }
    public boolean post(Runnable r) { return new android.os.Handler(android.os.Looper.getMainLooper()).post(r); }
    public final boolean requestFocus() { return false; }
    public void setOnClickListener(OnClickListener l) {}
    public void setEnabled(boolean on) {}
    public void setVisibility(int v) {}
    public void setContentDescription(CharSequence text) {}
    public void setLayoutParams(ViewGroup.LayoutParams p) {}
    public void setPadding(int left, int top, int right, int bottom) {}
    public void setPaddingRelative(int start, int top, int end, int bottom) {}
    public int getPaddingTop() { return 0; }
    public int getPaddingBottom() { return 0; }
    public int getPaddingStart() { return 0; }
    public int getPaddingEnd() { return 0; }
}
