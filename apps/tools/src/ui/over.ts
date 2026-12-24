/** What stands over the page, told to the styles by classes: every sheet and its scrim know of a player under them
 *  (`on-player`; `on-full`: one not made small; `on-gp`: its gestures go on under a menu), the player of a sheet over it
 *  (`under-sheet`), the page of a sheet (`has-sheet` on <body>). Called by whoever puts a sheet or a player on the page,
 *  takes it away, or makes the player small. (Never `body:has(…)`: with a rule on <body> that asks what is in the page,
 *  one thing put in anywhere had the whole app styled anew — tests/perfviews.cjs, «one thing put in».) */
export function standing(): void {
  const all = (s: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`body > ${s}`)];
  const players = all('.kt-player'), sheets = all('.sheet'), full = players.some((p) => !p.classList.contains('kt-mini')), gp = players.some((p) => p.classList.contains('kt-gp'));
  for (const s of [...sheets, ...all('.sheet-scrim')]) { s.classList.toggle('on-player', !!players.length); s.classList.toggle('on-full', full); s.classList.toggle('on-gp', gp); }
  for (const p of players) p.classList.toggle('under-sheet', !!sheets.length);
  document.body.classList.toggle('has-sheet', !!sheets.length);
}
