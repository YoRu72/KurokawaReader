package android.widget;

import android.content.Context;
import android.text.TextWatcher;
import android.text.method.MovementMethod;
import android.text.method.TransformationMethod;
import android.view.View;

public class TextView extends View {
    private CharSequence text = "", error;
    private int type;

    public TextView(Context context) { super(context); }

    public CharSequence getText() { return text; }
    public final void setText(CharSequence text) { this.text = text == null ? "" : text; }
    public final void setHint(CharSequence hint) {}
    public CharSequence getError() { return error; }
    public void setError(CharSequence error) { this.error = error; }
    public void setInputType(int type) { this.type = type; }
    public int getInputType() { return type; }
    public void setTextColor(int color) {}
    public final int getCurrentTextColor() { return 0xff000000; }
    public void setHorizontallyScrolling(boolean on) {}
    public final void setMovementMethod(MovementMethod method) {}
    public final void setTransformationMethod(TransformationMethod method) {}
    public void addTextChangedListener(TextWatcher watcher) {}
    public void removeTextChangedListener(TextWatcher watcher) {}
    public int getSelectionStart() { return 0; }
    public int getSelectionEnd() { return 0; }
}
