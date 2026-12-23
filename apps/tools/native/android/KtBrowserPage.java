package app.kurokawa.tools;

import android.content.Context;
import android.webkit.WebView;

/** A page's web view that tells how it moves: the bars slide with it, and it is pulled down to load again. */
final class KtBrowserPage extends WebView {
    interface Moves { void scrolled(int y, int was, int range); void over(); }
    Moves moves;
    KtBrowserPage(Context c) { super(c); }
    @Override protected void onScrollChanged(int x, int y, int ox, int oy) { super.onScrollChanged(x, y, ox, oy); if (moves != null && y != oy) moves.scrolled(y, oy, Math.max(0, computeVerticalScrollRange() - getHeight())); }
    /** (Told only once nothing inside the page took the movement: a list of its own, a map, a drawing keep theirs.) */
    @Override protected void onOverScrolled(int x, int y, boolean cx, boolean cy) { super.onOverScrolled(x, y, cx, cy); if (moves != null && cy && y <= 0) moves.over(); }
}
