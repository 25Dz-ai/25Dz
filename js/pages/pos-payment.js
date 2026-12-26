// Modal pembayaran: satu atau beberapa metode, kembalian otomatis.
import { html, render, $, delegate, raw } from '../lib/dom.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { errorText } from '../ui/states.js';
import { icon } from '../ui/icons.js';
import { settle } from '../lib/calc.js';
import { rupiah, num } from '../lib/format.js';
import { PAY_METHODS } from '../config/app.js';

const suggestions = total => [...new Set([total, ...[10000, 50000, 100000].map(s => Math.ceil(total / s) * s)])].filter(v => v > 0);

export function openPayment({ total, title = 'Pembayaran', allowPending = true, onSubmit }) {
  const payments = [{ method: 'cash', amount: total, ref: '' }];
  let pending = false;

  openModal({
    title,
    body: html`<form id="pay-form" novalidate>
      <p class="pay-total"><span>Total tagihan</span><strong>${rupiah(total)}</strong></p>
      <div data-rows></div>
      <p class="pay-result" data-result aria-live="polite"></p>
      ${allowPending && html`<label class="check"><input type="checkbox" data-pending> Belum dibayar, catat sebagai menunggu pembayaran</label>`}
      <p class="form-error" role="alert" hidden></p>
    </form>`,
    footer: html`<button type="button" class="btn" data-close>Batal</button>
      <button type="submit" form="pay-form" class="btn btn-primary" data-submit>Selesaikan transaksi</button>`,
    onMount: (el, close) => {
      const rows = $('[data-rows]', el);
      const form = $('#pay-form', el);
      const box = $('.form-error', el);

      function result() {
        const s = settle(total, payments);
        const out = $('[data-result]', el);
        out.className = `pay-result ${!pending && s.error ? 'text-danger' : ''}`;
        render(out, pending ? html`<span>Dibayar nanti</span><strong>${rupiah(total)}</strong>`
          : s.remaining ? html`<span>Kurang</span><strong>${rupiah(s.remaining)}</strong>`
          : html`<span>Kembalian</span><strong>${rupiah(s.change)}</strong>`);
      }

      function draw() {
        render(rows, pending ? html`` : html`
          ${payments.map((p, i) => html`<div class="pay-row">
            <select data-method="${i}" aria-label="Metode pembayaran ${i + 1}">${Object.entries(PAY_METHODS).map(([k, l]) => html`<option value="${k}" ${p.method === k && raw('selected')}>${l}</option>`)}</select>
            <input type="number" inputmode="numeric" min="0" step="1" data-amount="${i}" value="${p.amount || ''}" aria-label="Nominal ${PAY_METHODS[p.method]}">
            ${payments.length > 1 && html`<button type="button" class="btn-icon" data-remove="${i}" aria-label="Hapus metode ini">${icon('trash', 18)}</button>`}
            ${p.method !== 'cash' && html`<input class="pay-ref" data-ref="${i}" value="${p.ref}" maxlength="60" placeholder="Nomor referensi (opsional)" aria-label="Nomor referensi">`}
          </div>`)}
          ${payments.some(p => p.method === 'cash') && html`<div class="quick" role="group" aria-label="Nominal cepat">
            ${suggestions(total).map((v, i) => html`<button type="button" class="chip" data-quick="${v}">${i === 0 ? 'Uang pas' : num(v)}</button>`)}
          </div>`}
          <button type="button" class="btn-link" data-add>Tambah metode pembayaran</button>`);
        result();
      }

      delegate(el, 'change', '[data-method]', (e, t) => { payments[t.dataset.method].method = t.value; draw(); });
      delegate(el, 'input', '[data-amount]', (e, t) => { payments[t.dataset.amount].amount = Number(t.value) || 0; result(); });
      delegate(el, 'input', '[data-ref]', (e, t) => { payments[t.dataset.ref].ref = t.value; });
      delegate(el, 'focusin', '[data-amount]', (e, t) => t.select());
      delegate(el, 'click', '[data-remove]', (e, t) => { payments.splice(Number(t.dataset.remove), 1); draw(); });
      delegate(el, 'click', '[data-quick]', (e, t) => {
        const i = payments.findIndex(p => p.method === 'cash');
        payments[i].amount = Number(t.dataset.quick);
        $(`[data-amount="${i}"]`, el).value = t.dataset.quick;
        result();
      });
      delegate(el, 'click', '[data-add]', () => {
        const left = settle(total, payments).remaining;
        payments.push({ method: 'qris', amount: left, ref: '' });
        draw();
      });
      $('[data-pending]', el)?.addEventListener('change', e => { pending = e.target.checked; draw(); });

      form.addEventListener('submit', async e => {
        e.preventDefault();
        box.hidden = true;
        const s = settle(total, payments);
        if (!pending && s.error) { box.textContent = s.error; box.hidden = false; return; }
        const ok = await confirmDialog({
          title: 'Selesaikan transaksi?',
          message: pending ? `Total ${rupiah(total)} dicatat belum dibayar.` : `Dibayar ${rupiah(s.paid)}, kembalian ${rupiah(s.change)}.`,
          confirmText: 'Selesaikan',
        });
        if (!ok) return;
        const btn = $('[data-submit]', el);
        btn.disabled = true;
        btn.textContent = 'Memproses';
        try {
          await onSubmit(payments, pending);
          close();
        } catch (err) {
          console.error(err);
          box.textContent = errorText(err);
          box.hidden = false;
          btn.disabled = false;
          btn.textContent = 'Selesaikan transaksi';
        }
      });
      draw();
      $('[data-amount="0"]', el)?.focus();
    },
  });
}
