import java.io.*; import java.nio.file.*; import java.util.*;
/** KtVault: a file locked, its name hidden, unlocked back whole; a wrong password refused; a folder walked by the job. */
public class VaultT {
  static int fails = 0; static void ok(String what, boolean c) { System.out.println((c ? "ok   " : "FAIL ") + what); if (!c) fails++; }
  public static void main(String[] a) throws Exception {
    File d = Files.createTempDirectory("vault").toFile(); byte[] data = new byte[300 * 1024 + 7]; new Random(3).nextBytes(data); File src = new File(d, "secret photo.jpg"); Files.write(src.toPath(), data);
    File locked = KtVault.lock(src, "hunter2!", false, null);
    ok("locked file is named at random with the extension", locked.getName().endsWith(".kurokawa") && !locked.getName().contains("secret"));
    ok("nothing of the name in the bytes", !new String(Files.readAllBytes(locked.toPath()), "ISO-8859-1").contains("secret photo"));
    ok("peek with the password gives the name", "secret photo.jpg".equals(KtVault.peek(locked, "hunter2!")));
    ok("peek with a wrong password gives nothing", KtVault.peek(locked, "hunter3!") == null);
    File back = KtVault.unlock(locked, "hunter2!", new File(d, "out"), false, null);
    ok("unlocked whole with the name back", back.getName().equals("secret photo.jpg") && Arrays.equals(Files.readAllBytes(back.toPath()), data));
    try { KtVault.unlock(locked, "wrong", new File(d, "out2"), false, null); ok("wrong password refused", false); } catch (IOException e) { ok("wrong password refused: " + e.getMessage(), "wrongPassword".equals(e.getMessage())); }
    ok("no rubbish left by the refusal", new File(d, "out2").listFiles() == null || new File(d, "out2").listFiles().length == 0);
    // a folder, as the job
    File dir = new File(d, "album"); new File(dir, "sub").mkdirs(); Files.write(new File(dir, "a.txt").toPath(), "A".getBytes()); Files.write(new File(dir, "sub/b.txt").toPath(), "BB".getBytes());
    List<org.json.JSONObject> evs = new ArrayList<>();
    KtVault.run("j1", true, Collections.singletonList(dir), "pw", true, new java.util.concurrent.atomic.AtomicBoolean(), evs::add);
    org.json.JSONObject end = evs.get(evs.size() - 1);
    ok("folder locked file by file: " + end, end.getString("status").equals("done") && end.getInt("files") == 2 && !new File(dir, "a.txt").exists() && new File(dir, "sub").listFiles()[0].getName().endsWith(".kurokawa"));
    evs.clear(); KtVault.run("j2", false, Collections.singletonList(dir), "pw", true, new java.util.concurrent.atomic.AtomicBoolean(), evs::add);
    end = evs.get(evs.size() - 1); ok("and unlocked back: " + end.getString("status"), end.getString("status").equals("done") && new String(Files.readAllBytes(new File(dir, "sub/b.txt").toPath())).equals("BB"));
    evs.clear(); KtVault.run("j3", true, Collections.singletonList(dir), "pw", true, new java.util.concurrent.atomic.AtomicBoolean(), evs::add);
    evs.clear(); KtVault.run("j4", false, Collections.singletonList(dir), "nope", true, new java.util.concurrent.atomic.AtomicBoolean(), evs::add);
    end = evs.get(evs.size() - 1); ok("a wrong password stops the job with the reason", end.getString("status").equals("failed") && "wrongPassword".equals(end.optString("message")));
    // KRV2: pieces of 1 MiB, each sealed alone
    byte[] multi = new byte[(3 << 20) + 12345]; new Random(5).nextBytes(multi); File ms = new File(d, "multi.bin"); Files.write(ms.toPath(), multi);
    File ml = KtVault.lock(ms, "pw", false, null); byte[] mb = Files.readAllBytes(ml.toPath());
    ok("new files are KRV2", new String(mb, 0, 4, "US-ASCII").equals("KRV2"));
    ok("several pieces back whole", Arrays.equals(Files.readAllBytes(KtVault.unlock(ml, "pw", new File(d, "m1"), false, null).toPath()), multi));
    int head = 4 + 16 + 12, piece = KtVault.SEG + KtVault.TAG;
    File cut = new File(d, "cut.kurokawa"); Files.write(cut.toPath(), Arrays.copyOf(mb, head + 3 * piece));
    try { KtVault.unlock(cut, "pw", new File(d, "m2"), false, null); ok("a file cut at a piece's edge refused", false); } catch (IOException e) { ok("a file cut at a piece's edge refused", true); }
    ok("… and nothing left of it", new File(d, "m2").listFiles() == null || new File(d, "m2").listFiles().length == 0);
    byte[] sw = mb.clone(); System.arraycopy(mb, head + piece, sw, head + 2 * piece, piece); System.arraycopy(mb, head + 2 * piece, sw, head + piece, piece); File swf = new File(d, "swap.kurokawa"); Files.write(swf.toPath(), sw);
    try { KtVault.unlock(swf, "pw", new File(d, "m3"), false, null); ok("two pieces swapped refused", false); } catch (IOException e) { ok("two pieces swapped refused", true); }
    // KRV1 (the older single message) still opens
    { byte[] salt = new byte[16], iv = new byte[12]; new Random(9).nextBytes(salt); new Random(10).nextBytes(iv); javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding"); c.init(javax.crypto.Cipher.ENCRYPT_MODE, KtVault.key("old", salt), new javax.crypto.spec.GCMParameterSpec(128, iv));
      ByteArrayOutputStream plain = new ByteArrayOutputStream(); byte[] nm = "old.txt".getBytes("UTF-8"); plain.write(0); plain.write(nm.length); plain.write(nm); plain.write("OLD".getBytes("UTF-8"));
      ByteArrayOutputStream f1 = new ByteArrayOutputStream(); f1.write("KRV1".getBytes("US-ASCII")); f1.write(salt); f1.write(iv); f1.write(c.doFinal(plain.toByteArray())); File v1 = new File(d, "v1.kurokawa"); Files.write(v1.toPath(), f1.toByteArray());
      File b1 = KtVault.unlock(v1, "old", new File(d, "m4"), false, null); ok("a KRV1 file still opens", b1.getName().equals("old.txt") && new String(Files.readAllBytes(b1.toPath()), "UTF-8").equals("OLD")); }
    // A big file through a small heap (vault.sh runs this with -Xmx64m): streamed both ways, memory flat.
    { File bigf = new File(d, "episode.mkv"); byte[] chunk = new byte[1 << 20]; new Random(11).nextBytes(chunk); try (OutputStream o = new FileOutputStream(bigf)) { for (int i = 0; i < 160; i++) { chunk[0] = (byte) i; o.write(chunk); } }
      File bl = KtVault.lock(bigf, "pw", true, null); File bb = KtVault.unlock(bl, "pw", null, true, null);
      boolean same = bb.length() == 160L << 20; try (InputStream in = new FileInputStream(bb)) { byte[] got = new byte[1 << 20]; for (int i = 0; i < 160 && same; i++) { KtVault.readFully(in, got); chunk[0] = (byte) i; same = Arrays.equals(got, chunk); } }
      ok("160 MB locked and unlocked in a 64 MB heap", same && !bl.exists()); bb.delete(); }
    System.out.println(fails == 0 ? "all passed" : fails + " failed"); System.exit(fails == 0 ? 0 : 1);
  }
}
