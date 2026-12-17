package app.kurokawa.tools;

/**
 * What the phone is told about the player (KtMediaSession), decided from the player's state alone so it can be tested
 * off the phone (tests/native/mediaplan.sh): whether the session takes the headset's and the lock screen's buttons,
 * the buttons offered, the state shown, whether the media notification is up and whether it keeps the app running.
 * The rules: nothing at all with nothing open; away from the app the session answers only while playing on in the
 * background was chosen (else the player paused itself when the app was left, and a headset's button must not start it
 * again unseen); the notification only with background play on and something playing — kept, no longer holding the
 * app, once paused from it, so it can be played again or swiped away.
 */
final class KtMediaPlan {
    // (android.media.session.PlaybackState's values, copied so this class stays plain Java.)
    static final long A_STOP = 1L, A_PAUSE = 2L, A_PLAY = 4L, A_REWIND = 8L, A_PREVIOUS = 16L, A_NEXT = 32L, A_FAST_FORWARD = 64L, A_SEEK_TO = 256L, A_PLAY_PAUSE = 512L;
    static final int S_NONE = 0, S_PAUSED = 2, S_PLAYING = 3, S_BUFFERING = 6;

    final boolean active, notify, foreground; final long actions; final int state;
    private KtMediaPlan(boolean active, boolean notify, boolean foreground, long actions, int state) { this.active = active; this.notify = notify; this.foreground = foreground; this.actions = actions; this.state = state; }

    /** open: a file in the player; visible: the app on screen; background: Player › «Background play»; shown: the
     *  notification is up now. */
    static KtMediaPlan of(boolean open, boolean playing, boolean buffering, boolean visible, boolean background, boolean hasNext, boolean hasPrevious, boolean shown) {
        if (!open) return new KtMediaPlan(false, false, false, 0L, S_NONE);
        boolean active = visible || background;
        long acts = !active ? 0L : A_STOP | A_PLAY | A_PAUSE | A_PLAY_PAUSE | A_REWIND | A_FAST_FORWARD | A_SEEK_TO | (hasNext ? A_NEXT : 0L) | (hasPrevious ? A_PREVIOUS : 0L);
        int st = buffering && playing ? S_BUFFERING : playing ? S_PLAYING : S_PAUSED;
        boolean notify = background && (playing || shown);
        return new KtMediaPlan(active, notify, notify && playing, acts, st);
    }

    /** The notification's channel and buttons in the app's five languages (en, ar, ja, ko, zh): channel, play, pause,
     *  next, previous, repeat, shuffle. */
    static String[] words(String lang) {
        switch (lang == null ? "" : lang) {
            case "ar": return new String[] { "تشغيل الفيديو", "تشغيل", "إيقاف مؤقت", "التالي", "السابق", "تكرار", "ترتيب عشوائي" };
            case "ja": return new String[] { "動画の再生", "再生", "一時停止", "次へ", "前へ", "リピート", "シャッフル" };
            case "ko": return new String[] { "동영상 재생", "재생", "일시정지", "다음", "이전", "반복", "셔플" };
            case "zh": return new String[] { "视频播放", "播放", "暂停", "下一个", "上一个", "重复", "随机播放" };
            default: return new String[] { "Video playback", "Play", "Pause", "Next", "Previous", "Repeat", "Shuffle" };
        }
    }

    /** The repeat button's look for the page's mode (off, all, one): the drawable's name. Shuffle's: on or off. */
    static String repeatIcon(String mode) { return "one".equals(mode) ? "kt_repeat_one" : "all".equals(mode) ? "kt_repeat" : "kt_repeat_off"; }
    static String shuffleIcon(boolean on) { return on ? "kt_shuffle" : "kt_shuffle_off"; }

    /** Where the artwork the page names comes from: none, a data: picture, a web address, a file on the phone. */
    static final int ART_NONE = 0, ART_DATA = 1, ART_WEB = 2, ART_FILE = 3;
    static int artKind(String art) {
        if (art == null || art.isEmpty()) return ART_NONE;
        if (art.startsWith("data:image/") && art.contains(";base64,")) return ART_DATA;
        if (art.startsWith("https://") || art.startsWith("http://")) return ART_WEB;
        if (art.startsWith("/") && !art.contains("..")) return ART_FILE;
        return ART_NONE;
    }
    /** The decoder's sample size (a power of two) that brings a w×h picture to at most `max` on its longer side or just
     *  above — the lock screen's and the notification's picture need no more. */
    static int artSample(int w, int h, int max) { int s = 1; int big = Math.max(w, h); while (max > 0 && big / (s * 2) >= max) s *= 2; return s; }

    /** (C29, G24) Whether a headset's or Bluetooth key (android.view.KeyEvent's code) is dropped: every one when the reader
     *  turned the buttons off; play, pause and play/pause when their «Play» was set to do nothing (the headset's own
     *  hook button still plays and pauses: its double and triple presses are next and previous). */
    static boolean dropKey(int keyCode, boolean buttons, boolean playKey) {
        if (!buttons) return true;
        return !playKey && (keyCode == 85 /* PLAY_PAUSE */ || keyCode == 126 /* PLAY */ || keyCode == 127 /* PAUSE */);
    }

    /** A button's action (the session's callback or the notification's) as the page's media session names it. */
    static String action(String button) {
        if (button == null) return null;
        switch (button) {
            case "play": case "pause": case "stop": case "nexttrack": case "previoustrack": case "seekforward": case "seekbackward": case "seekto": case "repeat": case "shuffle": return button;
            default: return null;
        }
    }
}
