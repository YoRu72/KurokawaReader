// The music engine is for 0.28: off in 0.27 — no Files action, no bar, no second mpv core. Tests turn it on with
// window.__KT_TEST_MUSIC__ = true (tests/musicengine.cjs), as packs.ts's __KT_TEST_PACKS_BASE__.
export const MUSIC_ON = false;
export const musicOn = (): boolean => MUSIC_ON || (window as unknown as { __KT_TEST_MUSIC__?: unknown }).__KT_TEST_MUSIC__ === true;
