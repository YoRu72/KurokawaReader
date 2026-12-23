package android.widget;

import android.content.Context;
import android.text.Editable;
import android.text.SpannableString;

public class EditText extends TextView {
    public EditText(Context context) { super(context); }

    @Override public Editable getText() { return new Kept(super.getText()); }
    public void selectAll() {}
    public void setSelection(int index) {}
    public void setSelection(int start, int stop) {}

    private static final class Kept extends SpannableString implements Editable { Kept(CharSequence s) { super(s); } }
}
