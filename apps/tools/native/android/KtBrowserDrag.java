package app.kurokawa.tools;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.widget.AbsListView;
import android.widget.FrameLayout;
import android.widget.ImageView;

/** One of a list or a grid held and dragged: a picture of it follows the finger, the others make room, the list rolls at its edges; held and let go where it was, it is asked for its menu. */
final class KtBrowserDrag implements View.OnTouchListener {
    interface Into {
        /** Whether this one can be dragged (all can be held). */
        boolean may(int pos);
        /** Over another one: true when it now stands there. */
        boolean move(int from, int to);
        void hold(int pos);
        /** Let go: where it stands, and which one the finger is on (-1: none). */
        void drop(int pos, int on);
    }
    private final AbsListView list; private final FrameLayout layer; private final Into into; private final int slop, edge;
    private int at = -1, on = -1; private float x, y, fromX, fromY; private boolean may, moved; private ImageView ghost; private int gx, gy;
    private final Runnable roll = new Runnable() { @Override public void run() { if (at < 0) return; int d = y < edge ? -1 : y > list.getHeight() - edge ? 1 : 0; if (d != 0 && moved && list.canScrollList(d)) { list.scrollListBy(d * edge / 6); over(); } list.postOnAnimation(this); } };

    KtBrowserDrag(AbsListView list, FrameLayout layer, int edge, Into into) {
        this.list = list; this.layer = layer; this.into = into; this.edge = edge; slop = android.view.ViewConfiguration.get(list.getContext()).getScaledTouchSlop(); list.setOnTouchListener(this);
        list.setOnItemLongClickListener((l, v, pos, id) -> { lift(v, pos); return true; });
    }
    private void lift(View v, int pos) {
        at = pos; on = pos; moved = false; may = into.may(pos); fromX = x; fromY = y; list.requestDisallowInterceptTouchEvent(true); v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); if (!may || v.getWidth() <= 0) return;
        Bitmap b = Bitmap.createBitmap(v.getWidth(), v.getHeight(), Bitmap.Config.ARGB_8888); v.draw(new Canvas(b)); ghost = new ImageView(list.getContext()); ghost.setImageBitmap(b); ghost.setAlpha(.92f); ghost.setElevation(edge / 4f); ghost.setScaleX(1.04f); ghost.setScaleY(1.04f);
        int[] a = new int[2], o = new int[2]; v.getLocationOnScreen(a); layer.getLocationOnScreen(o); gx = a[0] - o[0]; gy = a[1] - o[1]; layer.addView(ghost, new FrameLayout.LayoutParams(v.getWidth(), v.getHeight())); ghost.setX(gx); ghost.setY(gy); list.postOnAnimation(roll);
    }
    /** (Held on the screen, but not by the finger: a screen reader's long press.) */
    boolean lifted() { return at >= 0; }
    private void over() { int p = list.pointToPosition((int) x, (int) y); if (p < 0 || p == at) { on = p; return; } if (p != on || moved) { on = p; if (into.move(at, p)) at = p; } }
    @Override public boolean onTouch(View v, MotionEvent e) {
        x = e.getX(); y = e.getY(); if (at < 0) return false;
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_MOVE: if (!moved && Math.hypot(x - fromX, y - fromY) > slop) moved = true; if (!moved || !may) return true; if (ghost != null) { ghost.setX(gx + x - fromX); ghost.setY(gy + y - fromY); } over(); return true;
            case MotionEvent.ACTION_UP: case MotionEvent.ACTION_CANCEL: { int p = at; boolean m = moved; at = -1; list.removeCallbacks(roll); if (ghost != null) { layer.removeView(ghost); ghost = null; } if (!m || !may) { if (e.getActionMasked() == MotionEvent.ACTION_UP) into.hold(p); into.drop(p, -1); } else into.drop(p, on); return true; }
            default: return true;
        }
    }
}
