package androidx.preference;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;

public abstract class PreferenceGroup extends Preference {
    private final List<Preference> list = new ArrayList<>();

    protected PreferenceGroup(Context context) { super(context); }

    public boolean addPreference(Preference preference) {
        if (list.contains(preference)) return true;
        preference.bind(getSharedPreferences());
        list.add(preference);
        return true;
    }

    public boolean removePreference(Preference preference) { return list.remove(preference); }
    public void removeAll() { list.clear(); }
    public int getPreferenceCount() { return list.size(); }
    public Preference getPreference(int index) { return list.get(index); }

    @SuppressWarnings("unchecked")
    public <T extends Preference> T findPreference(CharSequence key) {
        for (Preference p : list) {
            if (p.getKey() != null && p.getKey().contentEquals(key)) return (T) p;
            if (p instanceof PreferenceGroup) { T in = ((PreferenceGroup) p).findPreference(key); if (in != null) return in; }
        }
        return null;
    }

    @Override public void bind(SharedPreferences prefs) { super.bind(prefs); for (Preference p : list) p.bind(prefs); }
}
