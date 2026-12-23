package androidx.preference;

import android.content.Context;

public class EditTextPreference extends DialogPreference {
    public interface OnBindEditTextListener { void onBindEditText(android.widget.EditText editText); }

    private String text;

    public EditTextPreference(Context context) { super(context); }

    public String getText() {
        Object d = describedDefault();
        String now = getSharedPreferences() != null && hasKey() ? getSharedPreferences().getString(getKey(), null) : null;
        return now != null ? now : text != null ? text : d == null ? null : d.toString();
    }

    /** On a phone this also keeps the text; here a source calls it only to say what it shows, before anybody typed. */
    public void setText(String text) { this.text = text; }
    /** Shapes the phone's own text box; the page draws its own. */
    public void setOnBindEditTextListener(OnBindEditTextListener listener) {}
}
