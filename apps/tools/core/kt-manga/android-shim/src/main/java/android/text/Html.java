package android.text;

import java.util.Locale;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;

/** The text of a piece of HTML, with its lines; what is bold in it is not kept. */
public class Html {
    public static final int FROM_HTML_MODE_LEGACY = 0, FROM_HTML_MODE_COMPACT = 63;

    public static Spanned fromHtml(String source) { return fromHtml(source, FROM_HTML_MODE_LEGACY); }

    public static Spanned fromHtml(String source, int flags) {
        StringBuilder out = new StringBuilder();
        for (Node n : Jsoup.parseBodyFragment(source).body().childNodes()) add(n, out, flags == FROM_HTML_MODE_LEGACY ? 2 : 1);
        return new SpannableString(out);
    }

    private static void add(Node n, StringBuilder out, int gap) {
        if (n instanceof TextNode) {
            for (char c : ((TextNode) n).getWholeText().toCharArray()) {
                boolean space = c == ' ' || c == '\n' || c == '\t' || c == '\r';
                char last = out.length() == 0 ? '\n' : out.charAt(out.length() - 1);
                if (!space) out.append(c); else if (last != ' ' && last != '\n') out.append(' ');
            }
            return;
        }
        if (!(n instanceof Element)) return;
        String tag = ((Element) n).tagName().toLowerCase(Locale.ROOT);
        if (tag.equals("br")) { out.append('\n'); return; }
        if (tag.equals("img")) { out.append('\uFFFC'); return; }
        int lines = tag.matches("p|blockquote|h[1-6]|ul") ? gap : tag.matches("div|li") ? 1 : 0;
        breaks(out, lines);
        for (Node c : n.childNodes()) add(c, out, gap);
        breaks(out, lines);
    }

    private static void breaks(StringBuilder out, int lines) {
        int have = 0;
        while (have < out.length() && out.charAt(out.length() - 1 - have) == '\n') have++;
        if (out.length() > have) for (; have < lines; have++) out.append('\n');
    }

    public static String escapeHtml(CharSequence text) {
        StringBuilder out = new StringBuilder();
        text.toString().codePoints().forEach(c -> {
            if (c == '<') out.append("&lt;"); else if (c == '>') out.append("&gt;"); else if (c == '&') out.append("&amp;");
            else if (c > 0x7e || c < ' ') out.append("&#").append(c).append(';'); else out.append((char) c);
        });
        return out.toString();
    }
}
