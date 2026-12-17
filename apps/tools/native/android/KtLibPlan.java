package app.kurokawa.tools;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The video library's small rules on the phone, kept free of Android so tests/native/libplan.sh runs them: the cover
 * picture beside a video (its own name first, then a folder's poster or cover — the page's twin is views/vlib.ts
 * coverFor), where a list picture's frame is taken (a share of the length, held inside it), how far a cover is shrunk,
 * and a media track's kind and codec name from Android's MIME type (KtPlugin.videoProbe).
 */
final class KtLibPlan {
    private KtLibPlan() {}

    private static final String[] COVER_STEMS = { "poster", "cover", "folder", "fanart", "album", "art", "front" };
    private static final String[] COVER_EXTS = { "jpg", "jpeg", "png", "webp" };

    /** The sidecar picture for `videoName` among a folder's `names` (any case), or null. */
    static String coverFor(String videoName, String[] names) {
        if (videoName == null || names == null) return null;
        Map<String, String> low = new HashMap<>(); for (String n : names) if (n != null) low.put(n.toLowerCase(Locale.ROOT), n);
        int dot = videoName.lastIndexOf('.'); String stem = (dot > 0 ? videoName.substring(0, dot) : videoName).toLowerCase(Locale.ROOT);
        String[] stems = new String[COVER_STEMS.length + 1]; stems[0] = stem; System.arraycopy(COVER_STEMS, 0, stems, 1, COVER_STEMS.length);
        for (String s : stems) for (String e : COVER_EXTS) { String hit = low.get(s + "." + e); if (hit != null) return hit; }
        return null;
    }

    /** The frame's time in microseconds for a list picture at `pct` % of a `durMs` video (0: the start), held 0.1 s
     *  before its end; -1 when no share is chosen (the reader's own way). */
    static long frameAtUs(long durMs, int pct) {
        if (pct < 0) return -1L;
        if (pct == 0 || durMs <= 0) return 0L;
        long at = durMs * Math.min(100, pct) / 100L; long last = Math.max(0L, durMs - 100L);
        return Math.min(at, last) * 1000L;
    }

    /** BitmapFactory's inSampleSize for a `w`×`h` picture drawn at most `px` a side (a power of two). */
    static int sampleSize(int w, int h, int px) {
        int s = 1; if (w <= 0 || h <= 0 || px <= 0) return 1;
        while (Math.max(w, h) / (s * 2) >= px) s *= 2;
        return s;
    }

    /** video, audio, subtitle or other, from a track's MIME type. */
    static String trackType(String mime) {
        String m = mime == null ? "" : mime.toLowerCase(Locale.ROOT);
        if (m.startsWith("video/")) return "video";
        if (m.startsWith("audio/")) return "audio";
        if (m.startsWith("text/") || m.equals("application/x-subrip") || m.equals("application/ttml+xml") || m.equals("application/x-quicktime-tx3g") || m.equals("application/cea-608") || m.equals("application/cea-708") || m.equals("application/pgs") || m.equals("application/vobsub") || m.equals("application/dvbsubs")) return "subtitle";
        return "other";
    }

    private static final String[][] CODECS = {
        { "video/avc", "h264" }, { "video/hevc", "hevc" }, { "video/x-vnd.on2.vp9", "vp9" }, { "video/x-vnd.on2.vp8", "vp8" }, { "video/av01", "av1" }, { "video/mp4v-es", "mpeg4" }, { "video/3gpp", "h263" }, { "video/mpeg2", "mpeg2video" }, { "video/dolby-vision", "dvhe" },
        { "audio/mp4a-latm", "aac" }, { "audio/mpeg", "mp3" }, { "audio/opus", "opus" }, { "audio/vorbis", "vorbis" }, { "audio/flac", "flac" }, { "audio/ac3", "ac3" }, { "audio/eac3", "eac3" }, { "audio/true-hd", "truehd" }, { "audio/vnd.dts", "dts" }, { "audio/vnd.dts.hd", "dts" }, { "audio/raw", "pcm" }, { "audio/3gpp", "amr_nb" },
        { "application/x-subrip", "subrip" }, { "text/vtt", "webvtt" }, { "text/x-ssa", "ass" }, { "application/x-quicktime-tx3g", "mov_text" }, { "application/pgs", "hdmv_pgs_subtitle" }, { "application/vobsub", "dvd_subtitle" }, { "application/dvbsubs", "dvb_subtitle" }, { "application/ttml+xml", "ttml" }, { "application/cea-608", "eia_608" },
    };
    /** ffprobe's codec name for Android's MIME type, else the type's own last part. */
    static String codecOf(String mime) {
        String m = mime == null ? "" : mime.toLowerCase(Locale.ROOT);
        for (String[] c : CODECS) if (c[0].equals(m)) return c[1];
        int i = m.indexOf('/'); return i >= 0 ? m.substring(i + 1) : m;
    }

    /** The container's name from the file's extension (matroska, mp4…). */
    static String containerOf(String path) {
        String p = path == null ? "" : path.toLowerCase(Locale.ROOT); int i = p.lastIndexOf('.'); String e = i >= 0 ? p.substring(i + 1) : "";
        switch (e) { case "mkv": case "mka": return "matroska"; case "webm": return "webm"; case "mp4": case "m4v": case "m4a": return "mp4"; case "mov": return "mov"; case "avi": return "avi"; case "ts": case "m2ts": case "mts": return "mpegts"; case "flv": return "flv"; case "wmv": return "asf"; case "3gp": return "3gp"; case "ogv": case "ogg": return "ogg"; case "mpg": case "mpeg": return "mpeg"; default: return e; }
    }
}
