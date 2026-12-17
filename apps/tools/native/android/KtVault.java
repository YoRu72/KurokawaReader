package app.kurokawa.tools;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.crypto.Cipher;
import javax.crypto.CipherInputStream;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Files locked with a password: AES-256-GCM, the key from PBKDF2-HMAC-SHA256 (200 000 rounds, a fresh salt each),
 * the original name kept inside the ciphertext so the locked file shows only «<random>.kurokawa». Folders are locked
 * file by file (their shape kept). Unlocking checks the tag, so a wrong password or a damaged file is refused
 * rather than written out as rubbish. Nothing of the password is stored by this class.
 *
 * Layout: "KRV2" · salt[16] · iv[12] · segments: the plain stream nameLen[2] · name[utf8] · bytes… cut into 1 MiB
 * pieces, each sealed alone with AES-GCM (nonce: iv with the piece's number xored into its last four bytes; associated
 * data: one byte, 1 on the last piece), so a file of any size is streamed in little memory — Android's GCM keeps a whole
 * single message in memory until its end — and a piece removed, moved or cut off fails its tag.
 * Still read: "KRV1" · salt[16] · iv[12] · GCM( nameLen[2] · name[utf8] · bytes… ) — one message, the older layout.
 */
final class KtVault {
    static final String EXT = ".kurokawa";
    private static final byte[] MAGIC = "KRV1".getBytes(StandardCharsets.US_ASCII), MAGIC2 = "KRV2".getBytes(StandardCharsets.US_ASCII);
    static final int SEG = 1 << 20, TAG = 16;
    private static final int ROUNDS = 200_000;

    static SecretKeySpec key(String password, byte[] salt) throws Exception {
        SecretKeyFactory f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
        byte[] k = f.generateSecret(new PBEKeySpec(password.toCharArray(), salt, ROUNDS, 256)).getEncoded(); return new SecretKeySpec(k, "AES");
    }
    static boolean isLocked(File f) { return f.getName().endsWith(EXT) && f.isFile(); }

    /** One file locked beside itself (the source removed when asked); the locked file's path. */
    static File lock(File src, String password, boolean deleteAfter, Progress pr) throws Exception {
        byte[] salt = new byte[16], iv = new byte[12]; SecureRandom rnd = new SecureRandom(); rnd.nextBytes(salt); rnd.nextBytes(iv);
        byte[] rn = new byte[6]; rnd.nextBytes(rn); StringBuilder sb = new StringBuilder(); for (byte b : rn) sb.append(String.format(java.util.Locale.US, "%02x", b));
        File out = new File(src.getParentFile(), sb + EXT); File part = new File(out.getPath() + ".part");
        SecretKeySpec k = key(password, salt);
        byte[] name = src.getName().getBytes(StandardCharsets.UTF_8);
        try (OutputStream raw = new java.io.BufferedOutputStream(new FileOutputStream(part), 1 << 16)) {
            raw.write(MAGIC2); raw.write(salt); raw.write(iv);
            try (SegOut cs = new SegOut(raw, k, iv); InputStream in = new java.io.BufferedInputStream(new FileInputStream(src), 1 << 16)) {
                cs.write(new byte[] { (byte) (name.length >> 8), (byte) name.length }); cs.write(name);
                byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) { if (pr != null && pr.stopped()) throw new IOException("stopped"); cs.write(b, 0, n); if (pr != null) pr.on(n); }
            }
        } catch (Throwable e) { part.delete(); throw e; }
        if (!part.renameTo(out)) { part.delete(); throw new IOException("rename"); }
        if (deleteAfter && !src.delete()) throw new IOException("cannotDeleteSource");
        return out;
    }
    /** The name inside a locked file, when the password opens it (null: wrong password or not ours). */
    static String peek(File f, String password) { try (Opened o = open(f, password)) { return o.name; } catch (Exception e) { return null; } }
    static final class Opened implements java.io.Closeable { final InputStream in; final String name; Opened(InputStream in, String name) { this.in = in; this.name = name; } @Override public void close() throws IOException { in.close(); } }
    /** The plain bytes of a locked file, streamed; the name read first. A wrong password fails here or at the end (the tag). */
    static Opened open(File f, String password) throws Exception {
        InputStream raw = new java.io.BufferedInputStream(new FileInputStream(f), 1 << 16);
        byte[] m = new byte[4], salt = new byte[16], iv = new byte[12];
        boolean v2 = false;
        if (raw.read(m) != 4 || !((v2 = java.util.Arrays.equals(m, MAGIC2)) || java.util.Arrays.equals(m, MAGIC))) { raw.close(); throw new IOException("notLocked"); }
        readFully(raw, salt); readFully(raw, iv);
        InputStream cs;
        if (v2) cs = new SegIn(raw, key(password, salt), iv);
        else { Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, key(password, salt), new GCMParameterSpec(128, iv)); cs = new CipherInputStream(raw, c); }
        byte[] ln = new byte[2]; try { readFully(cs, ln); } catch (IOException e) { cs.close(); throw e; } int n = ((ln[0] & 0xff) << 8) | (ln[1] & 0xff); if (n < 1 || n > 1024) { cs.close(); throw new IOException("wrongPassword"); }
        byte[] name = new byte[n]; readFully(cs, name); String s = new String(name, StandardCharsets.UTF_8);
        if (s.contains("/") || s.contains("\0")) { cs.close(); throw new IOException("wrongPassword"); }
        return new Opened(cs, s);
    }
    /** A piece's nonce: the file's iv, the piece's number xored into its last four bytes. */
    static GCMParameterSpec nonce(byte[] iv, long k) throws IOException {
        if (k >= 1L << 32) throw new IOException("tooBig");
        byte[] n = iv.clone(); for (int i = 0; i < 4; i++) n[11 - i] ^= (byte) (k >>> (8 * i)); return new GCMParameterSpec(128, n);
    }
    /** KRV2 written: whole pieces sealed as they fill, the last (never empty: the name is in it) sealed on close. */
    static final class SegOut extends OutputStream {
        private final OutputStream raw; private final SecretKeySpec key; private final byte[] iv; private final Cipher c; private final byte[] buf = new byte[SEG], sealed = new byte[SEG + TAG]; private int at = 0; private long k = 0; private boolean closed = false;
        SegOut(OutputStream raw, SecretKeySpec key, byte[] iv) throws Exception { this.raw = raw; this.key = key; this.iv = iv; this.c = Cipher.getInstance("AES/GCM/NoPadding"); }
        @Override public void write(int b) throws IOException { write(new byte[] { (byte) b }, 0, 1); }
        @Override public void write(byte[] b, int off, int len) throws IOException { while (len > 0) { if (at == SEG) seal(false); int n = Math.min(len, SEG - at); System.arraycopy(b, off, buf, at, n); at += n; off += n; len -= n; } }
        private void seal(boolean last) throws IOException {
            try { c.init(Cipher.ENCRYPT_MODE, key, nonce(iv, k++)); c.updateAAD(new byte[] { (byte) (last ? 1 : 0) }); int n = c.doFinal(buf, 0, at, sealed, 0); raw.write(sealed, 0, n); at = 0; }
            catch (java.security.GeneralSecurityException e) { throw new IOException("seal", e); }
        }
        /** (Seals the last piece; the file under it is closed by its owner.) */
        @Override public void close() throws IOException { if (closed) return; closed = true; seal(true); raw.flush(); }
    }
    /** KRV2 read: a piece at a time, each checked before any of its bytes is given; the last one known by the end of
     *  the file and checked as last, so a file cut at a piece's edge is refused too. */
    static final class SegIn extends InputStream {
        private final InputStream raw; private final SecretKeySpec key; private final byte[] iv; private final Cipher c; private final byte[] ct = new byte[SEG + TAG], plain = new byte[SEG + TAG]; private int pos = 0, lim = 0, next = -1; private long k = 0; private boolean done = false;
        SegIn(InputStream raw, SecretKeySpec key, byte[] iv) throws Exception { this.raw = raw; this.key = key; this.iv = iv; this.c = Cipher.getInstance("AES/GCM/NoPadding"); }
        private boolean fill() throws IOException {
            if (done) return false;
            int got = 0; if (next >= 0) { ct[got++] = (byte) next; next = -1; }
            while (got < ct.length) { int n = raw.read(ct, got, ct.length - got); if (n <= 0) break; got += n; }
            boolean last = got < ct.length; if (!last) { next = raw.read(); last = next < 0; }
            if (got < TAG) throw new IOException("short");
            try { c.init(Cipher.DECRYPT_MODE, key, nonce(iv, k++)); c.updateAAD(new byte[] { (byte) (last ? 1 : 0) }); lim = c.doFinal(ct, 0, got, plain, 0); pos = 0; }
            catch (java.security.GeneralSecurityException e) { throw new IOException("tag", e); }
            done = last; return true;
        }
        @Override public int read() throws IOException { byte[] one = new byte[1]; int n = read(one, 0, 1); return n <= 0 ? -1 : one[0] & 0xff; }
        @Override public int read(byte[] b, int off, int len) throws IOException { if (len == 0) return 0; while (pos == lim) if (!fill()) return -1; int n = Math.min(len, lim - pos); System.arraycopy(plain, pos, b, off, n); pos += n; return n; }
        @Override public void close() throws IOException { raw.close(); }
    }
    static void readFully(InputStream in, byte[] b) throws IOException { int at = 0; while (at < b.length) { int n = in.read(b, at, b.length - at); if (n <= 0) throw new IOException("short"); at += n; } }
    /** Unlocked beside itself (or into `into`); a name already there gets « (2)». The locked file removed when asked. */
    static File unlock(File f, String password, File into, boolean deleteAfter, Progress pr) throws Exception {
        File part = null;
        try (Opened o = open(f, password)) {
            File dir = into == null ? f.getParentFile() : into; dir.mkdirs(); File out = KtFiles.keepBoth(new File(dir, o.name)); part = new File(out.getPath() + ".part");
            try (OutputStream os = new java.io.BufferedOutputStream(new FileOutputStream(part), 1 << 16)) { byte[] b = new byte[1 << 16]; int n; while ((n = o.in.read(b)) > 0) { if (pr != null && pr.stopped()) throw new IOException("stopped"); os.write(b, 0, n); if (pr != null) pr.on(n); } }
            if (!part.renameTo(out)) throw new IOException("rename");
            if (deleteAfter) f.delete();
            return out;
        } catch (javax.crypto.AEADBadTagException | java.io.IOException e) {
            if (part != null) part.delete();
            if (e instanceof javax.crypto.AEADBadTagException || String.valueOf(e.getMessage()).contains("tag") || String.valueOf(e.getCause()).contains("BadTag")) throw new IOException("wrongPassword");
            throw e;
        } catch (Throwable e) {
            // (No half file left whatever went wrong; out of memory — an old single-message file too big for the
            // phone — told as a failure, not let through to end the app.)
            if (part != null) part.delete();
            if (e instanceof OutOfMemoryError) throw new IOException("tooBig", e);
            throw e;
        }
    }
    interface Progress { void on(long n); boolean stopped(); }

    /** Lock or unlock many (folders walked), as a job on the «files» channel. */
    static void run(String id, boolean lock, List<File> paths, String password, boolean deleteAfter, AtomicBoolean stop, KtFiles.Events ev) {
        java.util.List<File> files = new java.util.ArrayList<>(); long[] total = { 0, 0 }; long[] done = { 0, 0 }; long[] told = { 0 }; java.util.List<String> failed = new java.util.ArrayList<>(); String[] why = { null };
        for (File p : paths) collect(p, files, total, lock);
        try {
            for (File f : files) {
                if (stop.get()) break;
                try {
                    Progress pr = new Progress() { public void on(long n) { done[0] += n; tell(ev, id, done, total, f.getName(), told); } public boolean stopped() { return stop.get(); } };
                    if (lock) lock(f, password, deleteAfter, pr); else unlock(f, password, null, deleteAfter, pr);
                    done[1]++;
                } catch (Throwable e) { failed.add(f.getAbsolutePath()); if ("wrongPassword".equals(e.getMessage())) { why[0] = "wrongPassword"; break; } if (stop.get()) break; }
            }
            org.json.JSONObject end = new org.json.JSONObject(); end.put("id", id); end.put("status", why[0] != null ? "failed" : stop.get() ? "cancelled" : "done"); if (why[0] != null) end.put("message", why[0]); end.put("done", done[0]); end.put("total", total[0]); end.put("files", done[1]); end.put("failed", new org.json.JSONArray(failed)); ev.on(end);
        } catch (Exception e) { try { org.json.JSONObject end = new org.json.JSONObject(); end.put("id", id); end.put("status", "failed"); end.put("message", String.valueOf(e.getMessage())); ev.on(end); } catch (Exception ignored) {} }
    }
    static void collect(File f, List<File> out, long[] total, boolean lock) {
        if (f.isDirectory()) { File[] k = f.listFiles(); if (k != null) for (File x : k) collect(x, out, total, lock); return; }
        if (!f.isFile()) return; if (lock == isLocked(f)) return; // (already locked / not locked)
        out.add(f); total[0] += f.length(); total[1]++;
    }
    static void tell(KtFiles.Events ev, String id, long[] done, long[] total, String name, long[] told) { long now = System.currentTimeMillis(); if (now - told[0] < 300) return; told[0] = now; try { org.json.JSONObject o = new org.json.JSONObject(); o.put("id", id); o.put("status", "progress"); o.put("done", done[0]); o.put("total", total[0]); o.put("files", done[1]); o.put("ofFiles", total[1]); o.put("name", name); ev.on(o); } catch (Exception ignored) {} }
}
