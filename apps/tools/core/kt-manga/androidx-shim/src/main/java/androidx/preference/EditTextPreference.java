package androidx.preference;

import android.content.Context;

public class EditTextPreference extends DialogPreference {
    public interface OnBindEditTextListener { void onBindEditText(android.widget.EditText editText); }

    private String text;
    private OnBindEditTextListener listener;

    public EditTextPreference(Context context) { super(context); }

    public String getText() {
        Object d = describedDefault();
        String now = getSharedPreferences() != null && hasKey() ? getSharedPreferences().getString(getKey(), null) : null;
        return now != null ? now : text != null ? text : d == null ? null : d.toString();
    }

    /** On a phone this also keeps the text; here a source calls it only to say what it shows, before anybody typed. */
    public void setText(String text) { this.text = text; }
    /** Shapes the phone's own text box. The page draws its own, and wants to know whether what is typed there is a secret. */
    public void setOnBindEditTextListener(OnBindEditTextListener listener) { this.listener = listener; }

    public boolean isSecret() {
        if (listener == null) return false;
        android.widget.EditText box;
        try { box = new android.widget.EditText(getContext()); listener.onBindEditText(box); } catch (RuntimeException e) { return false; }
        int kind = box.getInputType() & android.text.InputType.TYPE_MASK_CLASS, how = box.getInputType() & android.text.InputType.TYPE_MASK_VARIATION;
        return kind == android.text.InputType.TYPE_CLASS_TEXT
            ? how == android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD || how == android.text.InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD || how == android.text.InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
            : how == android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD && kind == android.text.InputType.TYPE_CLASS_NUMBER;
    }
}
