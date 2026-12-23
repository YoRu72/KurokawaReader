package android.net;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** An address, taken apart when somebody asks: scheme://authority/path?query#fragment. */
public abstract class Uri {
    public static final Uri EMPTY = parse("");

    public static Uri parse(String text) {
        if (text == null) throw new NullPointerException("uriString");
        return new Uri() { @Override public String toString() { return text; } };
    }

    public static Uri fromParts(String scheme, String ssp, String fragment) { return parse(encode(scheme) + ":" + encode(ssp) + (fragment == null ? "" : "#" + encode(fragment))); }

    @Override public abstract String toString();
    @Override public boolean equals(Object o) { return o instanceof Uri && toString().equals(o.toString()); }
    @Override public int hashCode() { return toString().hashCode(); }

    private String rest() { String t = toString(); int f = t.indexOf('#'); if (f >= 0) t = t.substring(0, f); String s = getScheme(); return s == null ? t : t.substring(s.length() + 1); }

    public String getScheme() {
        String t = toString();
        int c = t.indexOf(':');
        if (c <= 0) return null;
        for (int i = 0; i < c; i++) if ("/?#".indexOf(t.charAt(i)) >= 0) return null;
        return t.substring(0, c);
    }

    public String getEncodedSchemeSpecificPart() { return rest(); }
    public String getEncodedFragment() { int f = toString().indexOf('#'); return f < 0 ? null : toString().substring(f + 1); }
    public String getFragment() { return decode(getEncodedFragment()); }
    public boolean isAbsolute() { return getScheme() != null; }
    public boolean isRelative() { return getScheme() == null; }
    public boolean isHierarchical() { String s = rest(); return getScheme() == null || s.startsWith("/"); }
    public boolean isOpaque() { return !isHierarchical(); }

    public String getEncodedAuthority() {
        String r = rest();
        if (!r.startsWith("//")) return null;
        int end = 2;
        while (end < r.length() && "/\\?".indexOf(r.charAt(end)) < 0) end++;
        return r.substring(2, end);
    }

    public String getAuthority() { return decode(getEncodedAuthority()); }
    public String getUserInfo() { String a = getEncodedAuthority(); int at = a == null ? -1 : a.lastIndexOf('@'); return at < 0 ? null : decode(a.substring(0, at)); }

    private int portAt(String a) { int c = a.lastIndexOf(':'); return c > a.lastIndexOf(']') && c > a.lastIndexOf('@') ? c : -1; }

    public String getHost() {
        String a = getEncodedAuthority();
        if (a == null) return null;
        int c = portAt(a);
        return decode(a.substring(a.lastIndexOf('@') + 1, c < 0 ? a.length() : c));
    }

    public int getPort() {
        String a = getEncodedAuthority();
        int c = a == null ? -1 : portAt(a);
        if (c < 0) return -1;
        try { return Integer.parseInt(a.substring(c + 1)); } catch (NumberFormatException e) { return -1; }
    }

    public String getEncodedPath() {
        if (isOpaque()) return null;
        String r = rest(), a = getEncodedAuthority();
        if (a != null) r = r.substring(2 + a.length());
        int q = r.indexOf('?');
        return q < 0 ? r : r.substring(0, q);
    }

    public String getPath() { return decode(getEncodedPath()); }

    public List<String> getPathSegments() {
        String p = getEncodedPath();
        List<String> out = new ArrayList<>();
        if (p != null) for (String s : p.split("/")) if (!s.isEmpty()) out.add(decode(s));
        return Collections.unmodifiableList(out);
    }

    public String getLastPathSegment() { List<String> s = getPathSegments(); return s.isEmpty() ? null : s.get(s.size() - 1); }

    public String getEncodedQuery() { if (isOpaque()) return null; String r = rest(); int q = r.indexOf('?'); return q < 0 ? null : r.substring(q + 1); }
    public String getQuery() { return decode(getEncodedQuery()); }

    private List<String[]> pairs() {
        List<String[]> out = new ArrayList<>();
        String q = getEncodedQuery();
        if (q != null) for (String p : q.split("&")) {
            if (p.isEmpty()) continue;
            int e = p.indexOf('=');
            out.add(new String[] { decode(e < 0 ? p : p.substring(0, e), true), e < 0 ? "" : decode(p.substring(e + 1), true) });
        }
        return out;
    }

    public Set<String> getQueryParameterNames() { Set<String> out = new LinkedHashSet<>(); for (String[] p : pairs()) out.add(p[0]); return Collections.unmodifiableSet(out); }
    public List<String> getQueryParameters(String key) { List<String> out = new ArrayList<>(); for (String[] p : pairs()) if (p[0].equals(key)) out.add(p[1]); return Collections.unmodifiableList(out); }
    public String getQueryParameter(String key) { List<String> l = getQueryParameters(key); return l.isEmpty() ? null : l.get(0); }

    public Builder buildUpon() {
        Builder b = new Builder();
        b.scheme = getScheme(); b.authority = getEncodedAuthority(); b.path = getEncodedPath(); b.query = getEncodedQuery(); b.fragment = getEncodedFragment();
        if (isOpaque()) b.opaque = rest();
        return b;
    }

    public static Uri withAppendedPath(Uri base, String segment) { return base.buildUpon().appendEncodedPath(segment).build(); }

    public static String encode(String s) { return encode(s, null); }

    public static String encode(String s, String allow) {
        if (s == null) return null;
        StringBuilder out = new StringBuilder(s.length());
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            char c = (char) (b & 255);
            if (c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || "_-!.~'()*".indexOf(c) >= 0 || (allow != null && c < 128 && allow.indexOf(c) >= 0)) out.append(c);
            else out.append('%').append("0123456789ABCDEF".charAt(c >> 4)).append("0123456789ABCDEF".charAt(c & 15));
        }
        return out.toString();
    }

    public static String decode(String s) { return decode(s, false); }

    private static String decode(String s, boolean plus) {
        if (s == null || (s.indexOf('%') < 0 && !(plus && s.indexOf('+') >= 0))) return s;
        ByteArrayOutputStream out = new ByteArrayOutputStream(s.length());
        for (int i = 0; i < s.length(); ) {
            char c = s.charAt(i);
            int a = c == '%' && i + 2 < s.length() + 0 ? Character.digit(s.charAt(i + 1), 16) : -1, b = a < 0 ? -1 : Character.digit(s.charAt(i + 2), 16);
            if (b >= 0) { out.write(a << 4 | b); i += 3; continue; }
            if (plus && c == '+') { out.write(' '); i++; continue; }
            int cp = s.codePointAt(i);
            byte[] u = new String(Character.toChars(cp)).getBytes(StandardCharsets.UTF_8);
            out.write(u, 0, u.length);
            i += Character.charCount(cp);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    public static final class Builder {
        private String scheme, authority, path, query, fragment, opaque;

        public Builder() {}

        public Builder scheme(String s) { scheme = s; return this; }
        public Builder authority(String a) { authority = encode(a, "@:[]"); return this; }
        public Builder encodedAuthority(String a) { authority = a; return this; }
        public Builder path(String p) { path = encode(p, "/"); return this; }
        public Builder encodedPath(String p) { path = p; return this; }
        public Builder appendPath(String s) { return appendEncodedPath(encode(s)); }

        public Builder appendEncodedPath(String s) {
            path = path == null || path.isEmpty() ? "/" + s : path.endsWith("/") ? path + (s.startsWith("/") ? s.substring(1) : s) : s.startsWith("/") ? path + s : path + "/" + s;
            return this;
        }

        public Builder query(String q) { query = encode(q, "=&"); return this; }
        public Builder encodedQuery(String q) { query = q; return this; }
        public Builder clearQuery() { query = null; return this; }
        public Builder appendQueryParameter(String key, String value) { String p = encode(key) + "=" + encode(value); query = query == null || query.isEmpty() ? p : query + "&" + p; return this; }
        public Builder fragment(String f) { fragment = encode(f); return this; }
        public Builder encodedFragment(String f) { fragment = f; return this; }
        public Uri build() { return parse(toString()); }

        @Override public String toString() {
            StringBuilder b = new StringBuilder();
            if (scheme != null) b.append(scheme).append(':');
            if (opaque != null) b.append(opaque);
            else {
                if (authority != null) b.append("//").append(authority);
                if (path != null) b.append(path.isEmpty() || path.startsWith("/") || (authority == null && scheme == null) ? "" : "/").append(path);
                if (query != null) b.append('?').append(query);
            }
            if (fragment != null) b.append('#').append(fragment);
            return b.toString();
        }
    }
}
