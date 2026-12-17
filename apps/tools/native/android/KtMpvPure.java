package app.kurokawa.tools;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;
import org.json.JSONObject;

/** The phone's mpv: the decisions with no Android in them (tests/native/mpvpure.sh runs them on a computer) — the
 *  profile and the rendering API mpv is made with (KtMpv.ensure), the shaders pack unpacked (KtPacks), and the
 *  device's codecs sorted for the codec screen (KtPlugin.mpvCodecs). */
final class KtMpvPure {
    private KtMpvPure() {}

    /** mpv's built-in profiles the reader may choose (src/player/prefs.ts mpvProfile); anything else is «fast», the app's start. */
    static final String[] PROFILES = { "fast", "default", "high-quality", "gpu-hq", "low-latency", "sw-fast" };
    static String profile(String asked) { for (String p : PROFILES) if (p.equals(asked)) return p; return "fast"; }
    /** Vulkan (gpu-context androidvk) only when asked, on Android 13 or newer and with a Vulkan 1.3 driver (`vk13`:
     *  PackageManager's FEATURE_VULKAN_HARDWARE_VERSION) — older drivers lack what mpv's Vulkan path needs and leave
     *  the picture black; otherwise OpenGL ES, as before. */
    static String gpuContext(boolean vulkan, int sdk, boolean vk13) { return vulkan && sdk >= 33 && vk13 ? "androidvk" : "android"; }

    /** A shader's file name from the pack: plain, .glsl or .hook, no folder. */
    static boolean shaderName(String n) { return n != null && n.matches("[A-Za-z0-9._+-]{1,96}\\.(glsl|hook)") && !n.startsWith("."); }
    /** The shaders pack (desktop/shaders-pack.cjs: gzipped JSON, { files: { name: text } }) written into `dir`, each
     *  file under a temporary name first; a name that is not a plain shader file is skipped. The count written. */
    static int unpackShaders(InputStream gz, File dir) throws Exception {
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
        try (InputStream in = new GZIPInputStream(gz)) { byte[] buf = new byte[1 << 16]; int n; while ((n = in.read(buf)) > 0) { b.write(buf, 0, n); if (b.size() > (64 << 20)) throw new java.io.IOException("too big"); } }
        JSONObject files = new JSONObject(new String(b.toByteArray(), StandardCharsets.UTF_8)).getJSONObject("files");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("folder");
        int count = 0; java.util.Iterator<String> it = files.keys();
        while (it.hasNext()) {
            String name = it.next(); if (!shaderName(name)) continue;
            File out = new File(dir, name), part = new File(dir, name + ".part");
            try (OutputStream o = new FileOutputStream(part)) { o.write(files.getString(name).getBytes(StandardCharsets.UTF_8)); }
            if (!part.renameTo(out)) { part.delete(); throw new java.io.IOException("rename"); }
            count++;
        }
        return count;
    }

    /** A codec's kind from its type: «video», «audio» or «other» (subtitles, images). */
    static String kind(String mime) { String m = mime == null ? "" : mime.toLowerCase(java.util.Locale.ROOT); return m.startsWith("video/") ? "video" : m.startsWith("audio/") ? "audio" : "other"; }
    /** Whether a decoder runs in hardware: Android 10's own answer when there is one (`hw` not null); else by its name —
     *  Google's, the platform's Codec2 and FFmpeg's are software, the chip makers' are hardware. */
    static boolean hardware(String name, Boolean hw) {
        if (hw != null) return hw;
        String n = name == null ? "" : name.toLowerCase(java.util.Locale.ROOT);
        return !(n.startsWith("omx.google.") || n.startsWith("c2.android.") || n.contains("ffmpeg") || n.contains(".sw.") || n.endsWith(".sw"));
    }
    /** A type's short name for the screen: «video/hevc» → «HEVC», «audio/mp4a-latm» → «AAC». */
    static String label(String mime) {
        String m = mime == null ? "" : mime.toLowerCase(java.util.Locale.ROOT); String t = m.contains("/") ? m.substring(m.indexOf('/') + 1) : m;
        switch (t) {
            case "avc": return "H.264 (AVC)"; case "hevc": return "H.265 (HEVC)"; case "x-vnd.on2.vp8": return "VP8"; case "x-vnd.on2.vp9": return "VP9"; case "av01": return "AV1";
            case "dolby-vision": return "Dolby Vision"; case "mp4v-es": return "MPEG-4"; case "mpeg2": return "MPEG-2"; case "3gpp": return m.startsWith("audio/") ? "AMR-NB" : "H.263";
            case "mp4a-latm": return "AAC"; case "mpeg": return "MP3"; case "opus": return "Opus"; case "vorbis": return "Vorbis"; case "flac": return "FLAC"; case "ac3": return "AC-3"; case "eac3": return "E-AC-3"; case "eac3-joc": return "E-AC-3 JOC";
            case "ac4": return "AC-4"; case "vnd.dts": return "DTS"; case "vnd.dts.hd": return "DTS-HD"; case "true-hd": return "TrueHD"; case "raw": return "PCM"; case "amr-wb": return "AMR-WB";
            default: return t.toUpperCase(java.util.Locale.ROOT);
        }
    }
}
