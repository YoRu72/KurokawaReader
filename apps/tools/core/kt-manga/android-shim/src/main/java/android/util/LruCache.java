package android.util;

import java.util.LinkedHashMap;
import java.util.Map;

public class LruCache<K, V> {
    private final LinkedHashMap<K, V> map = new LinkedHashMap<>(0, 0.75f, true);
    private int size, maxSize;

    public LruCache(int maxSize) { if (maxSize <= 0) throw new IllegalArgumentException("maxSize <= 0"); this.maxSize = maxSize; }

    private int weigh(K key, V value) { int n = sizeOf(key, value); if (n < 0) throw new IllegalStateException("Negative size: " + key + "=" + value); return n; }

    public final V get(K key) {
        synchronized (this) { V v = map.get(key); if (v != null) return v; }
        V made = create(key);
        if (made == null) return null;
        synchronized (this) { V v = map.get(key); if (v != null) return v; map.put(key, made); size += weigh(key, made); }
        trimToSize(maxSize);
        return made;
    }

    public final V put(K key, V value) {
        V was;
        synchronized (this) { size += weigh(key, value); was = map.put(key, value); if (was != null) size -= weigh(key, was); }
        if (was != null) entryRemoved(false, key, was, value);
        trimToSize(maxSize);
        return was;
    }

    public final V remove(K key) {
        V was;
        synchronized (this) { was = map.remove(key); if (was != null) size -= weigh(key, was); }
        if (was != null) entryRemoved(false, key, was, null);
        return was;
    }

    public void trimToSize(int most) {
        while (true) {
            K key; V value;
            synchronized (this) {
                if (size <= most || map.isEmpty()) return;
                Map.Entry<K, V> e = map.entrySet().iterator().next();
                key = e.getKey(); value = e.getValue();
                map.remove(key);
                size -= weigh(key, value);
            }
            entryRemoved(true, key, value, null);
        }
    }

    public void resize(int maxSize) { synchronized (this) { this.maxSize = maxSize; } trimToSize(maxSize); }
    public final void evictAll() { trimToSize(-1); }
    public final synchronized int size() { return size; }
    public final synchronized int maxSize() { return maxSize; }
    public final synchronized Map<K, V> snapshot() { return new LinkedHashMap<>(map); }

    protected int sizeOf(K key, V value) { return 1; }
    protected V create(K key) { return null; }
    protected void entryRemoved(boolean evicted, K key, V oldValue, V newValue) {}
}
