package android.webkit;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import okhttp3.Cookie;
import okhttp3.HttpUrl;

/** The cookies of every source, in one place like a phone's: what the reader got by passing a site's page lands here. */
public class CookieManager {
    private static final CookieManager INSTANCE = new CookieManager();
    private static final int MOST = 3000;

    private final List<Cookie> all = new ArrayList<>();
    private File file;

    protected CookieManager() {}

    public static CookieManager getInstance() { return INSTANCE; }

    /** Where cookies with an end date are kept between runs. Not on a phone. */
    public synchronized void keepIn(File file) {
        this.file = file;
        all.clear();
        if (file == null || !file.isFile()) return;
        try {
            for (String line : Files.readAllLines(file.toPath(), StandardCharsets.UTF_8)) {
                int tab = line.indexOf('\t');
                HttpUrl url = tab < 0 ? null : HttpUrl.parse(line.substring(0, tab));
                Cookie c = url == null ? null : Cookie.parse(url, line.substring(tab + 1));
                if (c != null) all.add(c);
            }
        } catch (IOException e) { all.clear(); }
    }

    public synchronized void setCookie(String url, String value) {
        HttpUrl u = HttpUrl.parse(url);
        Cookie c = u == null ? null : Cookie.parse(u, value);
        if (c == null) return;
        boolean kept = c.persistent();
        for (int i = all.size() - 1; i >= 0; i--) {
            Cookie o = all.get(i);
            if (o.name().equals(c.name()) && o.domain().equals(c.domain()) && o.path().equals(c.path())) { kept |= o.persistent(); all.remove(i); }
        }
        if (c.expiresAt() > System.currentTimeMillis()) all.add(c);
        if (all.size() > MOST) all.remove(0);
        if (kept) flush();
    }

    public void setCookie(String url, String value, ValueCallback<Boolean> done) { setCookie(url, value); if (done != null) done.onReceiveValue(true); }

    /** «a=1; b=2», the longest path first; null when there is none. */
    public synchronized String getCookie(String url) {
        HttpUrl u = HttpUrl.parse(url);
        if (u == null) return null;
        long now = System.currentTimeMillis();
        List<Cookie> hit = new ArrayList<>();
        for (Cookie c : all) if (c.expiresAt() > now && c.matches(u)) hit.add(c);
        hit.sort((a, b) -> b.path().length() - a.path().length());
        StringBuilder s = new StringBuilder();
        for (Cookie c : hit) { if (s.length() > 0) s.append("; "); s.append(c.name()).append('=').append(c.value()); }
        return s.length() == 0 ? null : s.toString();
    }

    public synchronized boolean hasCookies() { return !all.isEmpty(); }
    public boolean acceptCookie() { return true; }
    public void setAcceptCookie(boolean accept) {}

    public synchronized void removeAllCookies(ValueCallback<Boolean> done) {
        boolean any = !all.isEmpty();
        all.clear();
        flush();
        if (done != null) done.onReceiveValue(any);
    }

    public synchronized void removeSessionCookies(ValueCallback<Boolean> done) {
        boolean any = all.removeIf(c -> !c.persistent());
        if (done != null) done.onReceiveValue(any);
    }

    public synchronized void flush() {
        if (file == null) return;
        long now = System.currentTimeMillis();
        List<String> lines = new ArrayList<>();
        for (Cookie c : all) if (c.persistent() && c.expiresAt() > now) lines.add((c.secure() ? "https://" : "http://") + host(c.domain()) + "/\t" + c);
        try {
            File part = new File(file.getPath() + ".part");
            Files.write(part.toPath(), lines, StandardCharsets.UTF_8);
            Files.move(part.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) { android.util.Log.w("cookies", "not kept", e); }
    }

    private static String host(String domain) { return domain.indexOf(':') >= 0 ? "[" + domain + "]" : domain; }
}
