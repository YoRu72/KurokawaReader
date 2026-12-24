package android.os;

import java.util.HashMap;
import java.util.Map;

public final class Bundle {
    private final Map<String, Object> all = new HashMap<>();

    public Bundle() {}

    @SuppressWarnings("unchecked") private <T> T of(String key, Class<T> type) { Object o = all.get(key); return type.isInstance(o) ? (T) o : null; }

    public boolean containsKey(String key) { return all.containsKey(key); }
    public String getString(String key) { return of(key, String.class); }
    public void putString(String key, String value) { all.put(key, value); }
    public int getInt(String key) { Integer i = of(key, Integer.class); return i == null ? 0 : i; }
    public void putInt(String key, int value) { all.put(key, value); }
    public boolean getBoolean(String key) { return Boolean.TRUE.equals(of(key, Boolean.class)); }
    public void putBoolean(String key, boolean value) { all.put(key, value); }
    public Bundle getBundle(String key) { return of(key, Bundle.class); }
    public void putBundle(String key, Bundle value) { all.put(key, value); }
}
