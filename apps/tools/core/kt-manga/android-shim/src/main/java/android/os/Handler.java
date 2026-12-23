package android.os;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public class Handler {
    private final Looper looper;
    private final ConcurrentHashMap<Runnable, ConcurrentLinkedQueue<Future<?>>> waiting = new ConcurrentHashMap<>();

    public Handler() { this(Looper.getMainLooper()); }
    public Handler(Looper looper) { this.looper = looper; }

    public final Looper getLooper() { return looper; }
    public final boolean post(Runnable r) { return postDelayed(r, 0); }

    public final boolean postDelayed(Runnable r, long ms) {
        ConcurrentLinkedQueue<Future<?>> mine = waiting.computeIfAbsent(r, k -> new ConcurrentLinkedQueue<>());
        mine.add(looper.queue.schedule(() -> {
            mine.removeIf(Future::isDone);
            try { r.run(); } catch (Throwable t) { android.util.Log.e("Handler", "a source's work failed", t); }
            waiting.computeIfPresent(r, (k, q) -> q.size() <= 1 ? null : q);
        }, Math.max(0, ms), TimeUnit.MILLISECONDS));
        return true;
    }

    public final void removeCallbacks(Runnable r) { ConcurrentLinkedQueue<Future<?>> q = waiting.remove(r); if (q != null) q.forEach(f -> f.cancel(false)); }
}
