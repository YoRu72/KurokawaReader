package android.os;

import java.util.Arrays;
import java.util.Locale;

/** The languages the user reads, most wanted first. */
public final class LocaleList {
    private static volatile LocaleList current;
    private final Locale[] list;

    public LocaleList(Locale... list) { this.list = list.clone(); }

    public static LocaleList getDefault() { LocaleList l = current; return l != null ? l : new LocaleList(Locale.getDefault()); }
    public static LocaleList getAdjustedDefault() { return getDefault(); }
    public static void setDefault(LocaleList locales) { current = locales; }
    public static LocaleList getEmptyLocaleList() { return new LocaleList(); }

    public static LocaleList forLanguageTags(String tags) {
        if (tags == null || tags.isEmpty()) return getEmptyLocaleList();
        return new LocaleList(Arrays.stream(tags.split(",")).map(t -> Locale.forLanguageTag(t.trim())).toArray(Locale[]::new));
    }

    public Locale get(int i) { return i >= 0 && i < list.length ? list[i] : null; }
    public boolean isEmpty() { return list.length == 0; }
    public int size() { return list.length; }
    public int indexOf(Locale locale) { return Arrays.asList(list).indexOf(locale); }

    public Locale getFirstMatch(String[] supported) {
        for (Locale l : list) for (String s : supported) if (Locale.forLanguageTag(s).getLanguage().equals(l.getLanguage())) return l;
        return get(0);
    }

    public String toLanguageTags() {
        StringBuilder b = new StringBuilder();
        for (Locale l : list) { if (b.length() > 0) b.append(','); b.append(l.toLanguageTag()); }
        return b.toString();
    }

    @Override public boolean equals(Object o) { return o instanceof LocaleList && Arrays.equals(list, ((LocaleList) o).list); }
    @Override public int hashCode() { return Arrays.hashCode(list); }
    @Override public String toString() { return "[" + toLanguageTags() + "]"; }
}
