// Small things every part of the interface uses.
import { ICON } from './icons.js';

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Folio as an app of its own for a computer. */
export const DESKTOP = 'https://github.com/proclus381/folio/releases/latest';
/** Is there one for where this runs? In a browser on Windows, a Mac or Linux; not in that app itself, nor on a tablet or a phone. (An iPad calls itself a Mac.) */
export const wantsDesktop = ({ userAgent = '', maxTouchPoints = 0 } = navigator, { protocol } = location) =>
  /^https?:$/.test(protocol) && (/Windows NT/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints < 2) || (/X11|Wayland/.test(userAgent) && !/CrOS/.test(userAgent))) && !/Android|Mobile|Electron\//.test(userAgent);

export const books = (n) => `${n} ${n === 1 ? 'book' : 'books'}`;

/** A slider's track fills up to its value. */
export const fill = (r) => r.style.setProperty('--v', ((r.value - r.min) / (r.max - r.min || 1)).toFixed(4));

/** A slider: the names of its ends (icons), its range, what it sets. */
export const slider = ({ k, min, max, step, value, name, from = '', to = '', cls = '', style = '' }) =>
  `<div class="sl">${ICON[from] || from}<span class="tk ${cls}"><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${esc(name)}" title="${esc(name)}" style="--v:${((value - min) / (max - min || 1)).toFixed(4)};${style}"></span>${ICON[to] || to}</div>`;

/** Tick one of a set. */
export const choose = (box, attr, key, state = 'aria-checked') => {
  const dataKey = attr.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  box.querySelectorAll(`[data-${attr}]`).forEach((b) => b.setAttribute(state, String(b.dataset[dataKey] === String(key))));
};

/** Keys typed into a field are the field's; Enter leaves it (or does `enter`). */
export function typing(field, enter = () => field.blur()) {
  field.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') enter();
    if (e.key === 'Escape') field.blur();
  });
}

/** A field to search with, as it stands in a panel's head. */
export const field = (id, name, value = '') => `<label class="find">${ICON.loupe}<input type="search" id="${id}" value="${esc(value)}" aria-label="${name}" placeholder="" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><span class="n" aria-live="polite"></span><button type="button" class="x" aria-label="Clear" title="Clear" hidden>${ICON.close}</button></label>`;
/** … its × empties it. */
export function clearing(input) {
  const x = input.parentElement.querySelector('.x');
  const show = () => (x.hidden = !input.value);
  input.addEventListener('input', show);
  x.addEventListener('click', (e) => {
    e.preventDefault();
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  });
  show();
}
