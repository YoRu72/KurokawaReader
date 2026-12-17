package app.kurokawa.tools;

/** The video output (mpv's «vo») the page asks for mid-file — the decoder sheet, or the picture tools leaving the direct
 *  decoder and coming back (src/player/vfx.ts) —: set on mpv now, or kept as the one in use and set when the next surface
 *  comes, so a surface made again never brings back an output that was left. */
final class KtVoPick {
    private KtVoPick() {}
    static final String SAME = "same", NOW = "now", LATER = "later";
    /** `asked`: the output asked for; `inUse`: the one kept; `surface`: a surface is there; `voOff`: the output is off
     *  until the next surface. */
    static String decide(String asked, String inUse, boolean surface, boolean voOff) {
        if (asked == null || asked.isEmpty() || asked.equals(inUse)) return SAME;
        return surface && !voOff ? NOW : LATER;
    }
}
