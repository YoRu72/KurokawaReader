package android.util;

import java.nio.charset.StandardCharsets;

public class Base64 {
    public static final int DEFAULT = 0, NO_PADDING = 1, NO_WRAP = 2, CRLF = 4, URL_SAFE = 8, NO_CLOSE = 16;

    private Base64() {}

    public static byte[] decode(String str, int flags) { return decode(str.getBytes(StandardCharsets.US_ASCII), flags); }
    public static byte[] decode(byte[] input, int flags) { return decode(input, 0, input.length, flags); }

    /** Like a phone's: line breaks and blanks are skipped, missing padding is accepted, any other stranger is an error. */
    public static byte[] decode(byte[] input, int offset, int len, int flags) {
        byte plus = (byte) ((flags & URL_SAFE) != 0 ? '-' : '+'), slash = (byte) ((flags & URL_SAFE) != 0 ? '_' : '/');
        byte[] clean = new byte[len];
        int n = 0;
        boolean padded = false;
        for (int i = offset; i < offset + len; i++) {
            byte b = input[i];
            if (b == '\n' || b == '\r' || b == ' ' || b == '\t') continue;
            if (b == '=') { padded = true; continue; }
            boolean letter = (b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9');
            if (padded || !(letter || b == plus || b == slash)) throw new IllegalArgumentException("bad base-64");
            clean[n++] = b == plus ? (byte) '+' : b == slash ? (byte) '/' : b;
        }
        if (n % 4 == 1) throw new IllegalArgumentException("bad base-64");
        return java.util.Base64.getDecoder().decode(java.util.Arrays.copyOf(clean, n));
    }

    public static String encodeToString(byte[] input, int flags) { return new String(encode(input, flags), StandardCharsets.US_ASCII); }
    public static String encodeToString(byte[] input, int offset, int len, int flags) { return new String(encode(input, offset, len, flags), StandardCharsets.US_ASCII); }
    public static byte[] encode(byte[] input, int flags) { return encode(input, 0, input.length, flags); }

    public static byte[] encode(byte[] input, int offset, int len, int flags) {
        java.util.Base64.Encoder e = (flags & URL_SAFE) != 0 ? java.util.Base64.getUrlEncoder() : java.util.Base64.getEncoder();
        if ((flags & NO_PADDING) != 0) e = e.withoutPadding();
        byte[] flat = e.encode(java.util.Arrays.copyOfRange(input, offset, offset + len));
        if ((flags & NO_WRAP) != 0 || flat.length == 0) return flat;
        // A phone breaks after 76 letters and ends the last line too.
        byte[] end = (flags & CRLF) != 0 ? new byte[] {'\r', '\n'} : new byte[] {'\n'};
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        for (int i = 0; i < flat.length; i += 76) { out.write(flat, i, Math.min(76, flat.length - i)); out.write(end, 0, end.length); }
        return out.toByteArray();
    }
}
