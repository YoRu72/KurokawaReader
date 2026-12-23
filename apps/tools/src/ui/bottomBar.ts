/** Where the phone's bar of places begins, from the top of the screen — what floats over the page's foot stands above it —:
 *  the screen's own foot when there is none there (a computer, the player, a phone on its side with the bar at its edge). */
export function bottomBarTop(): number {
  const nav = document.querySelector<HTMLElement>('.bottom-nav'); if (!nav || getComputedStyle(nav).display === 'none') return innerHeight;
  const r = nav.getBoundingClientRect(); return !r.height || r.width < innerWidth / 2 ? innerHeight : r.top;
}
