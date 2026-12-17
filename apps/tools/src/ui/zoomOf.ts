/** The CSS zoom `el` is drawn at — the interface size (styles/pcwide.css: the window's own, or one chosen by name), the
 *  player's controls zoomed back to it —; 1 with none, or where the browser has no `currentCSSZoom`. A length read from
 *  the window (getBoundingClientRect, clientX, innerWidth) divided by it is the same length in `el`'s own CSS px, which
 *  its left / top / width are multiplied by again when drawn. */
export const zoomOf = (el: Element | null | undefined): number => { const z = (el as { currentCSSZoom?: number } | null | undefined)?.currentCSSZoom; return z && z > 0 ? z : 1; };
