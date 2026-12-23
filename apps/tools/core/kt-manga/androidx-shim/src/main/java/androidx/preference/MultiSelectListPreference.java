package androidx.preference;

import android.content.Context;
import java.util.LinkedHashSet;
import java.util.Set;

public class MultiSelectListPreference extends DialogPreference {
    private CharSequence[] entries, entryValues;
    private Set<String> values;

    public MultiSelectListPreference(Context context) { super(context); }

    public CharSequence[] getEntries() { return entries; }
    public void setEntries(CharSequence[] entries) { this.entries = entries; }
    public CharSequence[] getEntryValues() { return entryValues; }
    public void setEntryValues(CharSequence[] values) { entryValues = values; }

    public Set<String> getValues() {
        Set<String> now = getSharedPreferences() != null && hasKey() ? getSharedPreferences().getStringSet(getKey(), null) : null;
        if (now != null) return now;
        if (values != null) return values;
        Set<String> out = new LinkedHashSet<>();
        if (describedDefault() instanceof Iterable) for (Object o : (Iterable<?>) describedDefault()) out.add(String.valueOf(o));
        return out;
    }

    public void setValues(Set<String> values) { this.values = values; }

    public int findIndexOfValue(String value) {
        if (value != null && entryValues != null) for (int i = entryValues.length - 1; i >= 0; i--) if (entryValues[i].toString().equals(value)) return i;
        return -1;
    }
}
