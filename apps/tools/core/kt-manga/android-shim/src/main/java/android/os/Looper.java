package android.os;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;

/** The one thread a phone draws with. Nothing is drawn here, but sources hand it work. */
public final class Looper {
    private static final Looper MAIN = new Looper();

    private volatile Thread thread;
    final ScheduledExecutorService queue = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "main looper"); t.setDaemon(true); thread = t; return t; });

    private Looper() {}

    public static Looper getMainLooper() { return MAIN; }
    public static Looper myLooper() { return MAIN.isCurrentThread() ? MAIN : null; }
    public boolean isCurrentThread() { return Thread.currentThread() == thread; }
    public Thread getThread() { return thread; }
}
