// placeholder: lane manga-people
// (Its own file wins: the page of an author or an artist. Until then a name leads to the search for their works.)
import { h } from '../../ui/dom';
import { navigate } from '../../router';
import type { Work } from '../../manga/types';

export type Role = 'any' | 'author' | 'artist';
export function openPerson(p: { name: string }, role: Role = 'any'): void { void role; navigate(`/manga/search?by=${encodeURIComponent(p.name)}`); }
/** A name that leads to everything they made. */
export function personLink(name: string, work?: Work, role: Role = 'any'): HTMLElement { void work; return h('button', { type: 'button', class: 'person-link', onclick: (e: Event) => { e.stopPropagation(); openPerson({ name }, role); } }, h('bdi', null, name)); }
