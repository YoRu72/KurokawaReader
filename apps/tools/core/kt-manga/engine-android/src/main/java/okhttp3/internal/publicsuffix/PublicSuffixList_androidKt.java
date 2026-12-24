package okhttp3.internal.publicsuffix;

/**
 * Where OkHttp finds its list of domain endings («.co.uk» is one), which says for whom a cookie may be. Its Android edition
 * looks among the app's assets; the engine is no app of its own, so the list lies beside its classes.
 */
public final class PublicSuffixList_androidKt {
    private PublicSuffixList_androidKt() {}

    public static PublicSuffixList getDefault(PublicSuffixList.Companion c) { return new ResourcePublicSuffixList(); }
}
