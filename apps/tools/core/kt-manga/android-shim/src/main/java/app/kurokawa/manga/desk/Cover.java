package app.kurokawa.manga.desk;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * The files that hold what a site let the reader in with, and what they typed for their own server: written under a key
 * that the app keeps with the system's own protection for the user, and that is never on the disk beside them.
 */
public final class Cover {
    /** Without a key: for the tests, and for a file nobody would miss. */
    public static final Cover NONE = new Cover(null);

    private static final byte[] MARK = "KTC1".getBytes(StandardCharsets.US_ASCII);
    private final SecretKeySpec key;

    public Cover(byte[] key) { this.key = key == null ? null : new SecretKeySpec(key, "AES"); }

    /** Null when there is no such file, or it was written under another key. */
    public String read(File file) throws IOException {
        if (file == null || !file.isFile()) return null;
        byte[] all = Files.readAllBytes(file.toPath());
        boolean covered = all.length > MARK.length + 12 && Arrays.equals(MARK, Arrays.copyOf(all, MARK.length));
        if (key == null) return covered ? null : new String(all, StandardCharsets.UTF_8);
        if (!covered) return null;
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, all, MARK.length, 12));
            return new String(c.doFinal(all, MARK.length + 12, all.length - MARK.length - 12), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) { return null; }
    }

    /** Whole or not at all. */
    public void write(File file, String text) throws IOException {
        byte[] all = text.getBytes(StandardCharsets.UTF_8);
        if (key != null) {
            try {
                byte[] iv = new byte[12];
                new SecureRandom().nextBytes(iv);
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
                byte[] body = c.doFinal(all);
                all = Arrays.copyOf(MARK, MARK.length + 12 + body.length);
                System.arraycopy(iv, 0, all, MARK.length, 12);
                System.arraycopy(body, 0, all, MARK.length + 12, body.length);
            } catch (GeneralSecurityException e) { throw new IOException(e); }
        }
        File part = new File(file.getPath() + ".part");
        Files.write(part.toPath(), all);
        Files.move(part.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
    }
}
