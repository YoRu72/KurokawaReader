package android.net;

/** Only what the engine itself names; the parts extensions call are added with the computer's stand-ins. */
public abstract class Uri {
    public static final Uri EMPTY = parse("");

    public static Uri parse(String text) {
        if (text == null) throw new NullPointerException("uriString");
        return new Uri() { @Override public String toString() { return text; } };
    }

    @Override public abstract String toString();
    @Override public boolean equals(Object o) { return o instanceof Uri && toString().equals(o.toString()); }
    @Override public int hashCode() { return toString().hashCode(); }
}
