import { html, render } from '../lib/dom.js';
import { icon } from './icons.js';

export function toast(message, type = 'ok', ms = type === 'ok' ? 3200 : 6500) {
  let box = document.getElementById('toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    box.popover = 'manual';
    document.body.append(box);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  render(el, html`${icon(type === 'ok' ? 'check' : 'alert', 18)}<span>${message}</span>`);
  box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  if (box.showPopover) {
    if (box.matches(':popover-open')) box.hidePopover();
    box.showPopover();
  }
  setTimeout(() => el.remove(), ms);
}
