// Dialog pendukung kasir: pelanggan, diskon, barang lain, pindai kamera, transaksi ditahan.
import { html, render, $, delegate, debounce } from '../lib/dom.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { formModal } from '../ui/form.js';
import { empty, loading, errorText } from '../ui/states.js';
import { toast } from '../ui/toast.js';
import { can } from '../core/permissions.js';
import { saveCustomer, MEMBER_LABELS } from '../services/customers.js';
import { fetchHeld, deleteHeld } from '../services/sales.js';
import { computeTotals } from '../lib/calc.js';
import { rupiah, fmtDateTime, num } from '../lib/format.js';
import { newId } from '../lib/ids.js';
import { state } from '../core/state.js';

export function pickCustomer(getCustomers, onPick) {
  openModal({
    title: 'Pelanggan',
    body: html`<label class="field"><span>Cari nama atau telepon</span><input type="search" data-q autocomplete="off"></label><div data-list></div>`,
    footer: html`<button type="button" class="btn" data-none>Tanpa pelanggan</button>
      ${can('customers', 'create') && html`<button type="button" class="btn btn-primary" data-new>Pelanggan baru</button>`}`,
    onMount: (el, close) => {
      const draw = () => {
        const q = $('[data-q]', el).value.trim().toLowerCase();
        const list = getCustomers().filter(c => !q || `${c.name} ${c.phone || ''}`.toLowerCase().includes(q)).slice(0, 30);
        render($('[data-list]', el), list.length
          ? html`<ul class="rows">${list.map(c => html`<li><button type="button" class="row-btn" data-id="${c.id}">
              <span><strong>${c.name}</strong><small>${c.phone || 'Tanpa telepon'}</small></span>
              <small>${MEMBER_LABELS[c.member || 'none']}, ${num(c.points || 0)} poin</small></button></li>`)}</ul>`
          : empty('Pelanggan tidak ditemukan'));
      };
      $('[data-q]', el).addEventListener('input', debounce(draw));
      delegate(el, 'click', '[data-id]', (e, t) => { onPick(getCustomers().find(c => c.id === t.dataset.id)); close(); });
      $('[data-none]', el).addEventListener('click', () => { onPick(null); close(); });
      $('[data-new]', el)?.addEventListener('click', () => {
        close();
        formModal({
          title: 'Pelanggan baru', size: 'sm',
          fields: [
            { name: 'name', label: 'Nama', required: true, wide: true },
            { name: 'phone', label: 'Nomor telepon', type: 'tel', wide: true },
          ],
          onSubmit: async d => { onPick((await saveCustomer({ ...d, email: '', address: '' })).customer); },
        });
      });
      draw();
    },
  });
}

export function discountModal({ title, type, value, onSave }) {
  formModal({
    title, size: 'sm', submitText: 'Terapkan',
    fields: [
      { name: 'type', label: 'Jenis diskon', type: 'select', options: [['amount', 'Nominal (Rp)'], ['percent', 'Persentase (%)']], wide: true },
      { name: 'value', label: 'Besar diskon', type: 'number', min: 0, wide: true, help: 'Isi 0 untuk menghapus diskon.' },
    ],
    values: { type, value: value || '' },
    onSubmit: async d => {
      if (d.type === 'percent' && d.value > 100) return { errors: { value: 'Maksimal 100' } };
      const error = onSave(d.type, d.value);
      return error ? { errors: { value: error } } : undefined;
    },
  });
}

export function customItemModal(onAdd) {
  formModal({
    title: 'Barang di luar katalog', size: 'sm', submitText: 'Tambahkan',
    fields: [
      { name: 'name', label: 'Nama barang', required: true, wide: true },
      { name: 'price', label: 'Harga satuan (Rp)', type: 'money', required: true, min: 1, wide: true },
      { name: 'qty', label: 'Jumlah', type: 'number', required: true, min: 0.001, wide: true },
    ],
    values: { qty: 1 },
    onSubmit: async d => onAdd({ key: `custom_${newId(8)}`, productId: '', name: d.name, price: Math.round(d.price), trackStock: false }, d.qty),
  });
}

export function scanModal(onCode) {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    toast('Browser ini belum bisa memindai lewat kamera. Pakai scanner barcode atau ketik kodenya lalu Enter.', 'error', 7000);
    return;
  }
  let stream = null, running = true;
  openModal({
    title: 'Pindai barcode', size: 'sm',
    body: html`<video class="scan-video" playsinline muted aria-label="Kamera pemindai"></video><p data-msg role="status">Arahkan kamera ke barcode.</p>`,
    onClose: () => { running = false; stream?.getTracks().forEach(t => t.stop()); },
    onMount: async (el, close) => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!running) return stream.getTracks().forEach(t => t.stop());
        const video = $('video', el);
        video.srcObject = stream;
        await video.play();
        const detector = new window.BarcodeDetector();
        while (running) {
          const found = await detector.detect(video).catch(() => []);
          if (found[0]?.rawValue) { close(); onCode(found[0].rawValue); break; }
          await new Promise(r => setTimeout(r, 200));
        }
      } catch (err) {
        $('[data-msg]', el).textContent = err.name === 'NotAllowedError' ? 'Izin kamera ditolak.' : 'Kamera tidak bisa dibuka.';
      }
    },
  });
}

export function heldModal({ hasItems, onResume }) {
  openModal({
    title: 'Transaksi ditahan',
    body: html`<div data-list>${loading()}</div>`,
    onMount: async (el, close) => {
      let list = [];
      const draw = () => render($('[data-list]', el), list.length
        ? html`<ul class="rows">${list.map(h => html`<li>
            <div><strong>${h.name}</strong><small>${fmtDateTime(h.at)}, ${h.cashierName}</small>
            <small>${h.cart.items.length} barang, ${rupiah(computeTotals(h.cart, state.settings).total)}</small></div>
            <div class="row-actions">
              <button type="button" class="btn btn-sm btn-primary" data-resume="${h.id}">Lanjutkan</button>
              <button type="button" class="btn btn-sm" data-del="${h.id}">Hapus</button>
            </div></li>`)}</ul>`
        : empty('Tidak ada transaksi ditahan'));
      try { list = await fetchHeld(); draw(); }
      catch (e) { render($('[data-list]', el), empty('Gagal memuat', errorText(e))); }
      delegate(el, 'click', '[data-resume]', async (e, t) => {
        const item = list.find(h => h.id === t.dataset.resume);
        if (hasItems() && !(await confirmDialog({ title: 'Ganti keranjang?', message: 'Keranjang yang sedang diisi akan dikosongkan.', danger: true }))) return;
        await deleteHeld(item.id);
        onResume(item.cart);
        close();
      });
      delegate(el, 'click', '[data-del]', async (e, t) => {
        if (!(await confirmDialog({ title: 'Hapus transaksi ditahan?', message: 'Data keranjang ini akan hilang.', danger: true, confirmText: 'Hapus' }))) return;
        await deleteHeld(t.dataset.del);
        list = list.filter(h => h.id !== t.dataset.del);
        draw();
      });
    },
  });
}
