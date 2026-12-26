// Modal berbasis <dialog>: fokus terperangkap dan Esc bawaan browser.
import { html, render, $, delegate } from '../lib/dom.js';
import { icon } from './icons.js';

export function openModal({ title, body, footer = '', size = 'md', onMount, onClose, dismissible = true }) {
  const dlg = document.createElement('dialog');
  dlg.className = `modal modal-${size}`;
  dlg.setAttribute('aria-labelledby', 'modal-title');
  render(dlg, html`
    <div class="modal-head">
      <h2 id="modal-title">${title}</h2>
      ${dismissible && html`<button type="button" class="btn-icon" data-close aria-label="Tutup">${icon('x')}</button>`}
    </div>
    <div class="modal-body">${body}</div>
    ${String(footer) && html`<div class="modal-foot">${footer}</div>`}`);
  const opener = document.activeElement;
  let closed = false;
  let done;
  const result = new Promise(res => { done = res; });
  const close = value => {
    if (closed) return;
    closed = true;
    dlg.close();
    dlg.remove();
    onClose?.();
    opener?.focus?.();
    done(value);
  };
  dlg.addEventListener('cancel', e => { e.preventDefault(); if (dismissible) close(); });
  delegate(dlg, 'click', '[data-close]', () => close());
  document.body.append(dlg);
  dlg.showModal();
  onMount?.(dlg, close);
  return { el: dlg, close, result };
}

export function confirmDialog({ title, message, confirmText = 'Ya, lanjutkan', danger = false, typeToConfirm = '' }) {
  const m = openModal({
    title,
    size: 'sm',
    body: html`<p>${message}</p>${typeToConfirm && html`<label class="field"><span>Ketik <b>${typeToConfirm}</b> untuk melanjutkan</span><input id="confirm-type" autocomplete="off"></label>`}`,
    footer: html`<button type="button" class="btn" data-close>Batal</button>
      <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok ${typeToConfirm && 'disabled'}>${confirmText}</button>`,
    onMount: (el, close) => {
      delegate(el, 'click', '[data-ok]', () => close(true));
      const input = $('#confirm-type', el);
      input?.addEventListener('input', () => { $('[data-ok]', el).disabled = input.value.trim() !== typeToConfirm; });
      (input || $('[data-ok]', el)).focus();
    },
  });
  return m.result.then(Boolean);
}
