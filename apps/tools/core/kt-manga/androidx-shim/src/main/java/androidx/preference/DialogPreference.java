package androidx.preference;

import android.content.Context;

public abstract class DialogPreference extends Preference {
    private CharSequence dialogTitle, dialogMessage;

    protected DialogPreference(Context context) { super(context); }

    public CharSequence getDialogTitle() { return dialogTitle; }
    public void setDialogTitle(CharSequence title) { dialogTitle = title; }
    public CharSequence getDialogMessage() { return dialogMessage; }
    public void setDialogMessage(CharSequence message) { dialogMessage = message; }
    public void setPositiveButtonText(CharSequence text) {}
    public void setNegativeButtonText(CharSequence text) {}
}
