package androidx.preference;

import android.content.Context;

public class ListPreference extends DialogPreference {
    private CharSequence[] entries, entryValues;
    private String value;

    public ListPreference(Context context) { super(context); }

    public CharSequence[] getEntries() { return entries; }
    public void setEntries(CharSequence[] entries) { this.entries = entries; }
    public CharSequence[] getEntryValues() { return entryValues; }
    public void setEntryValues(CharSequence[] values) { entryValues = values; }

    public String getValue() {
        String now = getSharedPreferences() != null && hasKey() ? getSharedPreferences().getString(getKey(), null) : null;
        Object d = describedDefault();
        return now != null ? now : value != null ? value : d == null ? null : d.toString();
    }

    public void setValue(String value) { this.value = value; }
    public void setValueIndex(int index) { if (entryValues != null) value = entryValues[index].toString(); }

    public int findIndexOfValue(String value) {
        if (value != null && entryValues != null) for (int i = entryValues.length - 1; i >= 0; i--) if (entryValues[i].toString().equals(value)) return i;
        return -1;
    }

    public CharSequence getEntry() { int i = findIndexOfValue(getValue()); return i >= 0 && entries != null && i < entries.length ? entries[i] : null; }

    /** «%s» in the line under the title stands for the chosen entry. */
    @Override public CharSequence getSummary() {
        CharSequence s = super.getSummary(), e = getEntry();
        return s == null || s.toString().indexOf("%s") < 0 ? s : s.toString().replace("%s", e == null ? "" : e);
    }
}
