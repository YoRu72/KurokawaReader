package android.text;

import java.lang.reflect.Array;
import java.util.ArrayList;
import java.util.List;

public class SpannableString implements Spannable {
    private final String text;
    private final List<Object[]> spans = new ArrayList<>();

    public SpannableString(CharSequence source) { text = source.toString(); }

    @Override public int length() { return text.length(); }
    @Override public char charAt(int i) { return text.charAt(i); }
    @Override public CharSequence subSequence(int start, int end) { return text.substring(start, end); }
    @Override public String toString() { return text; }

    @Override public void setSpan(Object what, int start, int end, int flags) {
        if (start < 0 || end > text.length() || start > end) throw new IndexOutOfBoundsException("setSpan (" + start + " ... " + end + ")");
        removeSpan(what);
        spans.add(new Object[] { what, start, end });
    }

    @Override public void removeSpan(Object what) { spans.removeIf(s -> s[0] == what); }
    private int at(Object tag, int i) { for (Object[] s : spans) if (s[0] == tag) return (int) s[i]; return -1; }
    @Override public int getSpanStart(Object tag) { return at(tag, 1); }
    @Override public int getSpanEnd(Object tag) { return at(tag, 2); }

    @SuppressWarnings("unchecked")
    @Override public <T> T[] getSpans(int start, int end, Class<T> type) {
        List<Object> out = new ArrayList<>();
        for (Object[] s : spans) if ((type == null || type.isInstance(s[0])) && (int) s[1] < end && (int) s[2] > start) out.add(s[0]);
        return (T[]) out.toArray((Object[]) Array.newInstance(type == null ? Object.class : type, 0));
    }
}
