package app.kurokawa.manga.desk;

import android.content.SharedPreferences;
import java.io.File;
import java.io.IOException;
import java.io.Reader;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;

/** A source's settings in a text file, one line each; the letter before a value is its type. */
final class DeskPreferences implements SharedPreferences {
    private final File file;
    private final Map<String, Object> values = new LinkedHashMap<>();
    private final Set<OnSharedPreferenceChangeListener> listeners = new CopyOnWriteArraySet<>();

    DeskPreferences(File file) {
        this.file = file;
        if (!file.isFile()) return;
        Properties p = new Properties();
        try (Reader r = Files.newBufferedReader(file.toPath(), StandardCharsets.UTF_8)) { p.load(r); }
        catch (IOException | IllegalArgumentException e) { return; }
        for (String k : p.stringPropertyNames()) { Object v = read(p.getProperty(k)); if (v != null) values.put(k, v); }
    }

    private static String write(Object v) {
        if (v instanceof String) return "s" + v;
        if (v instanceof Boolean) return "b" + v;
        if (v instanceof Integer) return "i" + v;
        if (v instanceof Long) return "l" + v;
        if (v instanceof Float) return "f" + v;
        StringBuilder b = new StringBuilder("S");
        for (Object s : (Set<?>) v) b.append(((String) s).length()).append(':').append(s);
        return b.toString();
    }

    private static Object read(String t) {
        if (t.isEmpty()) return null;
        String v = t.substring(1);
        try {
            switch (t.charAt(0)) {
                case 's': return v;
                case 'b': return Boolean.valueOf(v);
                case 'i': return Integer.valueOf(v);
                case 'l': return Long.valueOf(v);
                case 'f': return Float.valueOf(v);
                case 'S': {
                    Set<String> out = new LinkedHashSet<>();
                    for (int i = 0; i < v.length(); ) {
                        int c = v.indexOf(':', i), n = Integer.parseInt(v.substring(i, c));
                        out.add(v.substring(c + 1, c + 1 + n));
                        i = c + 1 + n;
                    }
                    return out;
                }
                default: return null;
            }
        } catch (RuntimeException e) { return null; }
    }

    private synchronized boolean save() {
        Properties p = new Properties();
        for (Map.Entry<String, Object> e : values.entrySet()) p.setProperty(e.getKey(), write(e.getValue()));
        File part = new File(file.getPath() + ".part");
        try {
            try (Writer w = Files.newBufferedWriter(part.toPath(), StandardCharsets.UTF_8)) { p.store(w, null); }
            Files.move(part.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
            return true;
        } catch (IOException e) { return false; }
    }

    private synchronized Object at(String key) { return values.get(key); }

    @Override public synchronized Map<String, ?> getAll() { return new HashMap<>(values); }
    @Override public String getString(String key, String def) { Object v = at(key); return v == null ? def : (String) v; }
    @SuppressWarnings("unchecked")
    @Override public Set<String> getStringSet(String key, Set<String> def) { Object v = at(key); return v == null ? def : new LinkedHashSet<>((Set<String>) v); }
    @Override public int getInt(String key, int def) { Object v = at(key); return v == null ? def : (Integer) v; }
    @Override public long getLong(String key, long def) { Object v = at(key); return v == null ? def : (Long) v; }
    @Override public float getFloat(String key, float def) { Object v = at(key); return v == null ? def : (Float) v; }
    @Override public boolean getBoolean(String key, boolean def) { Object v = at(key); return v == null ? def : (Boolean) v; }
    @Override public synchronized boolean contains(String key) { return values.containsKey(key); }
    @Override public void registerOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener l) { listeners.add(l); }
    @Override public void unregisterOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener l) { listeners.remove(l); }
    @Override public Editor edit() { return new Edit(); }

    private final class Edit implements Editor {
        private final Map<String, Object> put = new LinkedHashMap<>();
        private boolean wipe;

        private Editor set(String key, Object v) { put.put(key, v); return this; }
        @Override public Editor putString(String key, String v) { return set(key, v); }
        @Override public Editor putStringSet(String key, Set<String> v) { return set(key, v == null ? null : new LinkedHashSet<>(v)); }
        @Override public Editor putInt(String key, int v) { return set(key, v); }
        @Override public Editor putLong(String key, long v) { return set(key, v); }
        @Override public Editor putFloat(String key, float v) { return set(key, v); }
        @Override public Editor putBoolean(String key, boolean v) { return set(key, v); }
        @Override public Editor remove(String key) { return set(key, null); }
        @Override public Editor clear() { wipe = true; return this; }

        @Override public boolean commit() {
            Set<String> changed = new LinkedHashSet<>();
            boolean ok = true;
            synchronized (DeskPreferences.this) {
                if (wipe) { changed.addAll(values.keySet()); values.clear(); }
                for (Map.Entry<String, Object> e : put.entrySet()) {
                    Object was = e.getValue() == null ? values.remove(e.getKey()) : values.put(e.getKey(), e.getValue());
                    if (!Objects.equals(was, e.getValue())) changed.add(e.getKey());
                }
                if (!changed.isEmpty()) ok = save();
            }
            for (String k : changed) for (OnSharedPreferenceChangeListener l : listeners) l.onSharedPreferenceChanged(DeskPreferences.this, k);
            put.clear(); wipe = false;
            return ok;
        }

        @Override public void apply() { commit(); }
    }
}
