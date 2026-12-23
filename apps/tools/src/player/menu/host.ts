// The player's menus: one opener for every sheet over the player, so the content builders never know their container.
// A phone held upright: a bottom sheet; on its side (and a computer's sheets): a panel along the end edge,
// min(420px, 50vw) wide (styles: .sheet.kt-menu). The container follows the screen's turn while it is open.
import { openSheet } from '../../ui/dom';
import { t } from '../../i18n';

export interface MenuOpts {
  /** The menu's id (data-menu), for tests and styles. */ id?: string;
  /** 'tall': a portrait sheet up to 86% of the screen (tabs, long settings), not the usual 62%. */ size?: 'auto' | 'tall';
  /** Opened above the menu now open (a choice inside it) instead of replacing it. */ stack?: boolean;
  /** On a computer: a menu at this button (or the pointer), not the panel along the edge. */ at?: Event;
  onClose?: () => void; beforeClose?: () => boolean | Promise<boolean>;
}
export interface Menu { body: HTMLElement; actions: HTMLElement; close: () => void; el: HTMLElement }

export function openMenu(title: string, o: MenuOpts = {}): Menu {
  const sh = openSheet(title, t('close'), { stack: o.stack, at: o.at, onClose: o.onClose, beforeClose: o.beforeClose });
  sh.el.classList.add('kt-menu'); if (o.size === 'tall') sh.el.classList.add('kt-menu-tall'); if (o.id) sh.el.dataset.menu = o.id;
  return sh;
}
