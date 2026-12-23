package androidx.preference;

import android.content.Context;
import android.content.SharedPreferences;

/** One setting as a source describes it. Nothing is drawn: the engine reads it out and the page shows it. */
public class Preference {
    public interface OnPreferenceChangeListener { boolean onPreferenceChange(Preference preference, Object newValue); }
    public interface OnPreferenceClickListener { boolean onPreferenceClick(Preference preference); }
    public interface SummaryProvider<T extends Preference> { CharSequence provideSummary(T preference); }

    private final Context context;
    private String key;
    private CharSequence title, summary;
    private Object defaultValue;
    private boolean enabled = true, visible = true, persistent = true;
    private OnPreferenceChangeListener onChange;
    private OnPreferenceClickListener onClick;
    private SummaryProvider<?> summaryProvider;
    private SharedPreferences prefs;

    public Preference(Context context) { this.context = context; }

    public Context getContext() { return context; }
    public String getKey() { return key; }
    public void setKey(String key) { this.key = key; }
    public boolean hasKey() { return key != null && !key.isEmpty(); }
    public CharSequence getTitle() { return title; }
    public void setTitle(CharSequence title) { this.title = title; }
    public void setTitle(int resource) {}
    @SuppressWarnings({"unchecked", "rawtypes"})
    public CharSequence getSummary() { return summaryProvider != null ? ((SummaryProvider) summaryProvider).provideSummary(this) : summary; }
    public void setSummary(CharSequence summary) { this.summary = summary; }
    public void setSummary(int resource) {}
    public final void setSummaryProvider(SummaryProvider<?> provider) { summaryProvider = provider; }
    public final SummaryProvider<?> getSummaryProvider() { return summaryProvider; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public final boolean isVisible() { return visible; }
    public final void setVisible(boolean visible) { this.visible = visible; }
    public boolean isPersistent() { return persistent; }
    public void setPersistent(boolean persistent) { this.persistent = persistent; }
    public void setIconSpaceReserved(boolean reserved) {}
    public void setSingleLineTitle(boolean single) {}
    public void setSelectable(boolean selectable) {}
    public void setOrder(int order) {}
    public void setDependency(String key) {}
    public void setOnPreferenceChangeListener(OnPreferenceChangeListener listener) { onChange = listener; }
    public OnPreferenceChangeListener getOnPreferenceChangeListener() { return onChange; }
    public void setOnPreferenceClickListener(OnPreferenceClickListener listener) { onClick = listener; }
    public OnPreferenceClickListener getOnPreferenceClickListener() { return onClick; }
    public boolean callChangeListener(Object newValue) { return onChange == null || onChange.onPreferenceChange(this, newValue); }
    public void setDefaultValue(Object value) { defaultValue = value; }
    public SharedPreferences getSharedPreferences() { return prefs; }

    // Not androidx's own: how the engine reads and writes a setting.

    public Object describedDefault() { return defaultValue; }

    /** Given by the screen a setting is added to, so that it reads and writes that source's file. */
    public void bind(SharedPreferences prefs) { this.prefs = prefs; }
}
