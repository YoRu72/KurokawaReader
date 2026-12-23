package android.app;

import android.content.Context;
import android.content.DialogInterface;
import android.view.View;
import android.widget.Button;

public class AlertDialog extends Dialog {
    protected AlertDialog(Context context) { super(context); }

    public Button getButton(int which) { return null; }
    public void setView(View view) {}
    public void setMessage(CharSequence message) {}

    public static class Builder {
        private final AlertDialog made;
        private final Context context;

        public Builder(Context context) { this.context = context; made = new AlertDialog(context); }

        public Context getContext() { return context; }
        public Builder setTitle(CharSequence title) { return this; }
        public Builder setTitle(int id) { return this; }
        public Builder setMessage(CharSequence message) { return this; }
        public Builder setView(View view) { return this; }
        public Builder setCancelable(boolean can) { return this; }
        public Builder setPositiveButton(CharSequence text, DialogInterface.OnClickListener l) { return this; }
        public Builder setPositiveButton(int id, DialogInterface.OnClickListener l) { return this; }
        public Builder setNegativeButton(CharSequence text, DialogInterface.OnClickListener l) { return this; }
        public Builder setNegativeButton(int id, DialogInterface.OnClickListener l) { return this; }
        public Builder setNeutralButton(CharSequence text, DialogInterface.OnClickListener l) { return this; }
        public Builder setNeutralButton(int id, DialogInterface.OnClickListener l) { return this; }
        public Builder setOnCancelListener(DialogInterface.OnCancelListener l) { made.setOnCancelListener(l); return this; }
        public Builder setOnDismissListener(DialogInterface.OnDismissListener l) { made.setOnDismissListener(l); return this; }
        public AlertDialog create() { return made; }
        public AlertDialog show() { made.show(); return made; }
    }
}
