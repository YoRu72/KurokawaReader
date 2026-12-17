package app.kurokawa.tools;

/**
 * A player's Range header against a file of known size: what to answer (pure: tests/native/rangeplan.sh). Used by
 * the network storages' stream (KtStream /remote: an SMB, FTP, SFTP or WebDAV file read from an offset, so mpv seeks
 * in it without the whole file copied first).
 */
final class KtRangePlan {
    private KtRangePlan() {}
    /** {status, from, to}: 200 (the whole file), 206 (from..to, inclusive) or 416 (past the end). An unknown size (-1)
     *  answers 200 from the range's start with no length known (to = -1). */
    static long[] plan(String range, long size) {
        long from = 0, to = -1; boolean ranged = false;
        if (range != null) {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("^\\s*bytes\\s*=\\s*(\\d*)\\s*-\\s*(\\d*)").matcher(range);
            if (m.find() && !(m.group(1).isEmpty() && m.group(2).isEmpty())) {
                try {
                    if (m.group(1).isEmpty()) { long n = Long.parseLong(m.group(2)); if (size < 0) return new long[] { 200, 0, -1 }; from = Math.max(0, size - n); to = size - 1; }
                    else { from = Long.parseLong(m.group(1)); if (!m.group(2).isEmpty()) to = Long.parseLong(m.group(2)); }
                    ranged = true;
                } catch (NumberFormatException e) { ranged = false; from = 0; to = -1; }
            }
        }
        if (size < 0) return new long[] { 200, from, -1 };
        if (!ranged) return new long[] { 200, 0, size - 1 };
        if (from >= size || (to >= 0 && to < from)) return new long[] { 416, 0, -1 };
        if (to < 0 || to >= size) to = size - 1;
        return new long[] { 206, from, to };
    }
    /** The response's head for a plan (Content-Type `mime`, the file's `size`). */
    static String head(long[] p, long size, String mime) {
        StringBuilder sb = new StringBuilder();
        if (p[0] == 416) return "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */" + size + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        sb.append(p[0] == 206 ? "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes " + p[1] + "-" + p[2] + "/" + size + "\r\n" : "HTTP/1.1 200 OK\r\n");
        sb.append("Content-Type: ").append(mime).append("\r\nAccept-Ranges: bytes\r\n");
        if (p[2] >= 0) sb.append("Content-Length: ").append(p[2] - p[1] + 1).append("\r\n");
        sb.append("Connection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n");
        return sb.toString();
    }
}
