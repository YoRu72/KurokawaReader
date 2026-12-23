package android.util;

import java.io.PrintWriter;
import java.io.StringWriter;

/** Goes to standard error: standard output belongs to the line that tells the app the port and the key. */
public final class Log {
    public static final int VERBOSE = 2, DEBUG = 3, INFO = 4, WARN = 5, ERROR = 6, ASSERT = 7;
    /** Quieter by default than a phone's log, which nobody reads either. */
    public static volatile int level = WARN;

    private Log() {}

    public static boolean isLoggable(String tag, int priority) { return priority >= level; }

    public static int println(int priority, String tag, String msg) {
        if (priority < level) return 0;
        String line = "VDIWEA".charAt(Math.max(0, Math.min(5, priority - 2))) + "/" + tag + ": " + msg;
        System.err.println(line);
        return line.length();
    }

    private static int log(int priority, String tag, String msg, Throwable t) {
        return priority < level ? 0 : println(priority, tag, t == null ? msg : msg + '\n' + getStackTraceString(t));
    }

    public static String getStackTraceString(Throwable t) {
        if (t == null) return "";
        StringWriter w = new StringWriter();
        t.printStackTrace(new PrintWriter(w, true));
        return w.toString();
    }

    public static int v(String tag, String msg) { return log(VERBOSE, tag, msg, null); }
    public static int v(String tag, String msg, Throwable t) { return log(VERBOSE, tag, msg, t); }
    public static int d(String tag, String msg) { return log(DEBUG, tag, msg, null); }
    public static int d(String tag, String msg, Throwable t) { return log(DEBUG, tag, msg, t); }
    public static int i(String tag, String msg) { return log(INFO, tag, msg, null); }
    public static int i(String tag, String msg, Throwable t) { return log(INFO, tag, msg, t); }
    public static int w(String tag, String msg) { return log(WARN, tag, msg, null); }
    public static int w(String tag, String msg, Throwable t) { return log(WARN, tag, msg, t); }
    public static int w(String tag, Throwable t) { return log(WARN, tag, "", t); }
    public static int e(String tag, String msg) { return log(ERROR, tag, msg, null); }
    public static int e(String tag, String msg, Throwable t) { return log(ERROR, tag, msg, t); }
}
