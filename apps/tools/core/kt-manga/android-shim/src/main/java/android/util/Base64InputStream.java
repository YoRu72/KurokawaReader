package android.util;

import java.io.FilterInputStream;
import java.io.InputStream;

/** Reads only: nothing writes with it. */
public class Base64InputStream extends FilterInputStream {
    public Base64InputStream(InputStream in, int flags) {
        super((flags & Base64.URL_SAFE) != 0 ? java.util.Base64.getUrlDecoder().wrap(in) : java.util.Base64.getMimeDecoder().wrap(in));
    }
}
