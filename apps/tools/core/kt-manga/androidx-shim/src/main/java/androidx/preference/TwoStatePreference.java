package androidx.preference;

import android.content.Context;

public abstract class TwoStatePreference extends Preference {
    private CharSequence on, off;
    private Boolean checked;

    protected TwoStatePreference(Context context) { super(context); }

    public boolean isChecked() {
        boolean base = checked != null ? checked : Boolean.TRUE.equals(describedDefault());
        return getSharedPreferences() != null && hasKey() ? getSharedPreferences().getBoolean(getKey(), base) : base;
    }

    public void setChecked(boolean checked) { this.checked = checked; }
    public CharSequence getSummaryOn() { return on; }
    public void setSummaryOn(CharSequence text) { on = text; }
    public CharSequence getSummaryOff() { return off; }
    public void setSummaryOff(CharSequence text) { off = text; }
    public void setDisableDependentsState(boolean state) {}

    @Override public CharSequence getSummary() { CharSequence s = isChecked() ? on : off; return s != null ? s : super.getSummary(); }
}
