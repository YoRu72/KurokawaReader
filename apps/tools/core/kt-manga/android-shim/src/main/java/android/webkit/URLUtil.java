package android.webkit;

import java.util.Locale;

public final class URLUtil {
    private URLUtil() {}

    public static boolean isHttpUrl(String url) { return url != null && url.toLowerCase(Locale.ROOT).startsWith("http://"); }
    public static boolean isHttpsUrl(String url) { return url != null && url.toLowerCase(Locale.ROOT).startsWith("https://"); }
    public static boolean isNetworkUrl(String url) { return isHttpUrl(url) || isHttpsUrl(url); }

    public static boolean isValidUrl(String url) {
        if (isNetworkUrl(url)) return true;
        String u = url == null ? "" : url.toLowerCase(Locale.ROOT);
        return u.startsWith("file://") || u.startsWith("content:") || u.startsWith("about:") || u.startsWith("data:") || u.startsWith("javascript:");
    }
}
