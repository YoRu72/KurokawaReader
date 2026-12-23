package android.widget;

import android.content.Context;

/** A line shown for a moment on a phone. Here it goes to the log. */
public class Toast {
    public static final int LENGTH_SHORT = 0, LENGTH_LONG = 1;

    private final CharSequence text;

    private Toast(CharSequence text) { this.text = text; }

    public static Toast makeText(Context context, CharSequence text, int duration) { return new Toast(text); }

    public void show() { android.util.Log.i("Toast", String.valueOf(text)); }
}
