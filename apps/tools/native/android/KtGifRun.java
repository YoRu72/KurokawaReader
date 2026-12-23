package app.kurokawa.tools;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.LongConsumer;

/**
 * Tools 0.28: a GIF made on the phone by the app's own encoder (kt-core's gifenc.rs through KtCore — the encoder the
 * computer uses, so quality, motion, lossy, fast and the loop count mean the same on both). ffmpeg, started from the
 * page's plan, writes raw RGBA frames to its standard output; each whole frame is handed to the encoder and forgotten,
 * so one frame is all the memory a GIF of any length needs here, and nothing as large as the frames is written.
 * Plain Java (no Android class): tests/native/gifrun.sh runs it with the machine's own ffmpeg.
 */
final class KtGifRun {
    private KtGifRun() {}

    /** What the page asks for: the frames' size and rate (per 1000 s), the look, the file. */
    static final class Ask {
        String out = "", quality = "balanced";
        int w, h, loop;
        long fpsMilli = 12000;
        /** 0–100, or null for the quality's own. */
        Integer motion, lossy;
        boolean fast;
    }
    static final class Result {
        int code; String log = ""; boolean cancelled;
        long bytes, frames, framesIn;
    }
    /** Why this Ask cannot be made here, or null. */
    static String refusal(Ask a) {
        if (!KtCore.available()) return "no-core";
        if (a.w < 1 || a.h < 1 || a.w > 4096 || a.h > 4096) return "the picture's size is not known";
        if (a.out == null || a.out.isEmpty()) return "no file to write";
        return null;
    }

    /** Runs it to the end. `started` is given ffmpeg's process (for a cancel to end it), `at` the frames read so far. */
    static Result run(ProcessBuilder ffmpeg, Ask a, BooleanSupplier cancelled, Consumer<Process> started, LongConsumer at) {
        Result r = new Result(); String no = refusal(a);
        if (no != null) { r.code = "no-core".equals(no) ? 127 : 1; r.log = no; return r; }
        Process p;
        try { p = ffmpeg.redirectErrorStream(false).start(); } catch (IOException e) { r.code = 127; r.log = "pack:ffmpeg"; return r; }
        started.accept(p);
        final StringBuilder said = new StringBuilder(); Thread err = new Thread(() -> drain(p.getErrorStream(), said)); err.setDaemon(true); err.start();
        long h = 0; String why = null;
        try (InputStream in = new BufferedInputStream(p.getInputStream(), 1 << 18)) {
            h = ((Number) KtCore.r("gif.open", "out", a.out, "w", a.w, "h", a.h, "fpsMilli", a.fpsMilli, "quality", a.quality, "motion", a.motion, "lossy", a.lossy, "fast", a.fast, "loop", a.loop)).longValue();
            final String arg = "{\"h\":" + h + "}"; final byte[] frame = new byte[a.w * a.h * 4];
            while (!cancelled.getAsBoolean() && whole(in, frame)) { KtCore.callBytes("bytes.gifFrame", arg, frame); r.framesIn++; at.accept(r.framesIn); }
        } catch (Throwable t) { why = String.valueOf(t.getMessage()); }
        if (why != null || cancelled.getAsBoolean()) p.destroy();
        int code = -1; try { code = p.waitFor(); err.join(2000); } catch (InterruptedException e) { p.destroy(); Thread.currentThread().interrupt(); }
        boolean stop = cancelled.getAsBoolean();
        if (!stop && why == null && code == 0 && r.framesIn > 0) {
            try {
                Map<?, ?> m = (Map<?, ?>) KtCore.r("gif.finish", "h", h); h = 0;
                r.bytes = ((Number) m.get("bytes")).longValue(); r.frames = ((Number) m.get("frames")).longValue(); return r;
            } catch (Throwable t) { why = String.valueOf(t.getMessage()); }
        }
        // (Not finished: the encoder let go, the part of a file removed, and ffmpeg's own reason first.)
        if (h != 0) try { KtCore.r("gif.cancel", "h", h); } catch (Throwable ignored) {}
        new File(a.out).delete();
        r.cancelled = stop; r.code = stop ? 255 : 1;
        String ff; synchronized (said) { ff = lastLine(said.toString()); }
        r.log = stop ? "cancelled" : why != null && why.startsWith("write:") ? why : code != 0 && !ff.isEmpty() ? ff : why != null ? why : r.framesIn == 0 ? "no frame decoded" : "ffmpeg " + code;
        return r;
    }

    /** One whole frame read; false at the end (a part of one at the end is dropped). */
    static boolean whole(InputStream in, byte[] b) throws IOException {
        int got = 0; while (got < b.length) { int n = in.read(b, got, b.length - got); if (n < 0) return false; got += n; } return true;
    }
    private static void drain(InputStream in, StringBuilder keep) {
        byte[] b = new byte[8192];
        try { for (int n; (n = in.read(b)) >= 0; ) synchronized (keep) { keep.append(new String(b, 0, n, StandardCharsets.UTF_8)); if (keep.length() > 40000) keep.delete(0, keep.length() - 20000); } } catch (IOException ignored) {}
    }
    /** ffmpeg's last words: its reason when it fails. */
    static String lastLine(String s) {
        String[] ls = s.split("[\r\n]+"); for (int k = ls.length - 1; k >= 0; k--) { String l = ls[k].trim(); if (!l.isEmpty()) return l.length() > 300 ? l.substring(0, 300) : l; } return "";
    }
    /** The page's list of arguments, checked: ffmpeg's frames must come to the pipe, and nowhere else. */
    static boolean toPipe(List<String> args) { return args != null && args.size() > 2 && "pipe:1".equals(args.get(args.size() - 1)) && args.contains("rawvideo"); }
}
