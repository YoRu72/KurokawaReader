package android.app;

import android.content.Context;
import android.content.DialogInterface;
import android.view.View;
import android.view.Window;

/** There is nowhere to show one: it answers as if it had been closed at once, so that nothing waits for it. */
public class Dialog implements DialogInterface {
    private final Context context;
    private final Window window = new Window();
    private OnCancelListener onCancel;
    private OnDismissListener onDismiss;

    public Dialog(Context context) { this(context, 0); }
    public Dialog(Context context, int theme) { this.context = context; }

    public final Context getContext() { return context; }
    public Window getWindow() { return window; }
    public boolean isShowing() { return false; }
    public void setContentView(View view) {}
    public void setCancelable(boolean can) {}
    public void setCanceledOnTouchOutside(boolean cancel) {}
    public void setTitle(CharSequence title) {}
    public void setOnCancelListener(OnCancelListener l) { onCancel = l; }
    public void setOnDismissListener(OnDismissListener l) { onDismiss = l; }
    public void setOnShowListener(OnShowListener l) {}

    public void show() { android.util.Log.w("Dialog", "a source wanted to show a window; there is none here"); cancel(); }
    @Override public void cancel() { if (onCancel != null) onCancel.onCancel(this); dismiss(); }
    @Override public void dismiss() { OnDismissListener l = onDismiss; onDismiss = null; if (l != null) l.onDismiss(this); }
}
