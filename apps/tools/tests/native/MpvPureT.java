import java.io.File;
import java.nio.charset.StandardCharsets;

/** tests/native/mpvpure.sh: the phone's mpv decisions (KtMpvPure) — the profile and the rendering API it is made with,
 *  the shaders pack unpacked (a made-up pack: two shaders and names that must be skipped), the codecs sorted. */
public class MpvPureT {
    static int fails = 0, passes = 0;
    static void ok(String n, boolean c) { if (c) passes++; else { fails++; System.out.println("FAIL " + n); } }
    public static void main(String[] a) throws Exception {
        ok("a known profile kept", KtMpvPure.profile("high-quality").equals("high-quality") && KtMpvPure.profile("low-latency").equals("low-latency") && KtMpvPure.profile("sw-fast").equals("sw-fast"));
        ok("an unknown or empty profile is fast", KtMpvPure.profile("x;quit").equals("fast") && KtMpvPure.profile(null).equals("fast") && KtMpvPure.profile("").equals("fast"));
        ok("Vulkan on Android 13+ with Vulkan 1.3 only, when asked", KtMpvPure.gpuContext(true, 33, true).equals("androidvk") && KtMpvPure.gpuContext(true, 34, true).equals("androidvk") && KtMpvPure.gpuContext(true, 34, false).equals("android") && KtMpvPure.gpuContext(true, 32, true).equals("android") && KtMpvPure.gpuContext(false, 35, true).equals("android"));
        ok("shader names: plain .glsl/.hook only", KtMpvPure.shaderName("Anime4K_Clamp_Highlights.glsl") && KtMpvPure.shaderName("ravu-lite-r3.hook") && !KtMpvPure.shaderName("../x.glsl") && !KtMpvPure.shaderName("a/b.glsl") && !KtMpvPure.shaderName("x.so") && !KtMpvPure.shaderName(".glsl") && !KtMpvPure.shaderName(null));
        // (A made-up pack: two shaders, a path out of the folder and a library — the last two skipped.)
        String json = "{\"version\":\"2\",\"files\":{\"one.glsl\":\"//!HOOK MAIN\\n\",\"two.hook\":\"// two\",\"../evil.glsl\":\"x\",\"lib.so\":\"x\"}}";
        java.io.ByteArrayOutputStream gz = new java.io.ByteArrayOutputStream(); try (java.util.zip.GZIPOutputStream g = new java.util.zip.GZIPOutputStream(gz)) { g.write(json.getBytes(StandardCharsets.UTF_8)); }
        File dir = java.nio.file.Files.createTempDirectory("kt-shaders").toFile(); File files = new File(dir, "files");
        int n = KtMpvPure.unpackShaders(new java.io.ByteArrayInputStream(gz.toByteArray()), files);
        ok("the pack: two shaders written, nothing else", n == 2 && new File(files, "one.glsl").isFile() && new File(files, "two.hook").isFile() && !new File(dir, "evil.glsl").exists() && !new File(files, "lib.so").exists() && files.list().length == 2);
        ok("a shader's text as packed", new String(java.nio.file.Files.readAllBytes(new File(files, "one.glsl").toPath()), StandardCharsets.UTF_8).equals("//!HOOK MAIN\n"));
        boolean threw = false; try { KtMpvPure.unpackShaders(new java.io.ByteArrayInputStream("not gzip".getBytes(StandardCharsets.UTF_8)), files); } catch (Exception e) { threw = true; } ok("a broken pack refused", threw);
        ok("kinds", KtMpvPure.kind("video/hevc").equals("video") && KtMpvPure.kind("audio/opus").equals("audio") && KtMpvPure.kind("image/vnd.android.heic").equals("other") && KtMpvPure.kind(null).equals("other"));
        ok("hardware: Android 10's answer wins", KtMpvPure.hardware("OMX.google.h264.decoder", Boolean.TRUE) && !KtMpvPure.hardware("c2.qti.avc.decoder", Boolean.FALSE));
        ok("hardware by name before Android 10", !KtMpvPure.hardware("OMX.google.h264.decoder", null) && !KtMpvPure.hardware("c2.android.av1.decoder", null) && !KtMpvPure.hardware("OMX.ffmpeg.hevc.decoder", null) && KtMpvPure.hardware("c2.qti.hevc.decoder", null) && KtMpvPure.hardware("OMX.Exynos.AVC.Decoder", null));
        ok("labels", KtMpvPure.label("video/hevc").equals("H.265 (HEVC)") && KtMpvPure.label("video/av01").equals("AV1") && KtMpvPure.label("audio/mp4a-latm").equals("AAC") && KtMpvPure.label("audio/vnd.dts").equals("DTS") && KtMpvPure.label("audio/3gpp").equals("AMR-NB") && KtMpvPure.label("video/x-unknown").equals("X-UNKNOWN"));
        System.out.println(fails == 0 ? "all " + passes + " passed" : fails + " FAILED");
        System.exit(fails == 0 ? 0 : 1);
    }
}
