package app.kurokawa.tools;

import java.util.ArrayDeque;

/**
 * How fast a file job goes and how long it still takes, from its progress reports: the speed over the last few
 * seconds, the time left over a longer stretch, both told anew at most once a second. kt-core's transferpace.rs, rule
 * for rule (the same moments in both tests). Plain Java; moments come in as seconds.
 *
 * The moving average is adapted from RustyFiles' crates/rf-core/src/transfer.rs (SpeedMeter, eta_secs):
 *   MIT License — Copyright (c) 2026 Özer Güzel (gelenmedya)
 */
final class KtPace {
    static final double SPEED_SECS = 5, LEFT_SECS = 20;
    private static final double MIN_SPAN = 0.75, STALL = 1.5, MAX_LEFT = 100 * 3600.0, CLOSE = 0.1;

    /** {seconds, bytes done}, oldest first; one at or before the window's start is kept, as its base. */
    private final ArrayDeque<double[]> samples = new ArrayDeque<>();
    private double toldAt = Double.NaN; private long toldSpeed = -1, toldLeft = -1;

    void push(double t, long done) {
        double[] last = samples.peekLast();
        if (last != null) { if (t < last[0]) return; if (done < last[1]) rest(); }
        last = samples.pollLast();
        if (last != null) { double[] before = samples.peekLast(); if (before == null || t - before[0] >= CLOSE) samples.addLast(last); }
        samples.addLast(new double[] { t, done });
        while (samples.size() >= 2) { double[] first = samples.pollFirst(); if (samples.peekFirst()[0] > t - LEFT_SECS) { samples.addFirst(first); break; } }
    }
    /** The job waited (a question to the reader): the time spent is not the disk's. */
    void rest() { samples.clear(); toldAt = Double.NaN; toldSpeed = toldLeft = -1; }

    /** Bytes a second over the last `window` seconds up to `now`; -1 while there is too little to go on, 0 once the reports have stopped. */
    double rate(double now, double window) {
        double[] end = samples.peekLast(); if (end == null) return -1;
        double cut = now - window; double[] before = null, after = null;
        for (double[] s : samples) { if (s[0] <= cut) before = s; else { after = s; break; } }
        double baseT, baseD;
        if (before == null) { baseT = samples.peekFirst()[0]; baseD = samples.peekFirst()[1]; }
        else { baseT = cut; baseD = after != null && after[0] - before[0] <= STALL ? before[1] + Math.floor((after[1] - before[1]) * (cut - before[0]) / (after[0] - before[0])) : before[1]; }
        double moved = Math.max(0, end[1] - baseD);
        if (now - end[0] >= STALL) return baseT >= end[0] ? 0 : moved / Math.max(now - baseT, MIN_SPAN);
        double span = Math.max(now, end[0]) - baseT;
        return end[0] <= baseT || span < MIN_SPAN ? -1 : moved / span;
    }
    /** Seconds still to go for `rest` bytes; -1 when it cannot be said. */
    double left(double now, long rest) { double r = rate(now, LEFT_SECS); if (rest <= 0 || r <= 0) return -1; double s = rest / r; return s <= MAX_LEFT ? s : -1; }

    /** The report taken in, and what is shown with it: {bytes a second, seconds left}, -1 for what is not known, the same for a second. */
    long[] tell(double t, long done, long total) {
        push(t, done);
        if (!(t - toldAt < 1 && toldSpeed >= 0)) {
            double r = rate(t, SPEED_SECS); toldSpeed = r >= 1 ? Math.round(r) : -1;
            double l = toldSpeed < 0 ? -1 : left(t, Math.max(0, total - done)); toldLeft = l < 0 ? -1 : (long) Math.ceil(l); toldAt = t;
        }
        return new long[] { toldSpeed, toldLeft };
    }
}
