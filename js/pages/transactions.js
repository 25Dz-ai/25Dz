// Riwayat transaksi: detail, cetak ulang, lunasi, batalkan, retur.
import { html, render, $ } from '../lib/dom.js';
import { state } from '../core/state.js';
import { can } from '../core/permissions.js';
import { fetchSales, cancelSale, refundSale, confirmPayment } from '../services/sales.js';
import { currentShift } from '../services/shifts.js';
import { withSupervisor } from '../services/auth.js';
import { refundQuote, lineNet } from '../lib/calc.js';
import { rupiah, num, fmtDateTime } from '../lib/format.js';
import { PAY_METHODS, TX_STATUS } from '../config/app.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { rangeFilter } from '../ui/range.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { formModal } from '../ui/form.js';
import { loading, errorState } from '../ui/states.js';
import { toast } from '../ui/toast.js';
import { exportButtons, bindExport } from '../ui/export.js';
import { icon } from '../ui/icons.js';
import { printReceipt, receiptPreview } from '../printer/index.js';
import { openPayment } from './pos-payment.js';

export const statusBadge = s => html`<span class="status status-${s}">${TX_STATUS[s] || s}</span>`;
const methods = t => [...new Set((t.payments || []).map(p => PAY_METHODS[p.method]))].join(', ') || '-';
const drawerShift = async () => {
  const s = await currentShift().catch(() => null);
  return s?.branchId === state.branchId ? s.id : '';
};

export default async function transactions(root) {
  let list = [], table = null, token = 0;
  render(root, html`<div class="page-head">
      <div data-range></div>
      ${can('transactions', 'export') && exportButtons(['csv', 'xlsx'])}
    </div>
    <div data-table></div>`);
  const getRange = rangeFilter($('[data-range]', root), { initial: '7d', onChange: () => load() });
  const host = $('[data-table]', root);

  async function load() {
    const mine = ++token;
    render(host, loading());
    const r = getRange();
    try { list = await fetchSales([state.branchId], r.from, r.to); }
    catch (err) {
      if (mine !== token) return;
      render(host, errorState(err));
      $('[data-retry]', host).addEventListener('click', load);
      return;
    }
    if (mine !== token) return;
    const cashiers = [...new Map(list.map(t => [t.cashierId, t.cashierName])).entries()];
    const fresh = document.createElement('div');
    host.replaceChildren(fresh);
    table = dataTable(fresh, {
      rows: list,
      searchKeys: ['number', 'customerName'], searchPlaceholder: 'Cari nomor transaksi atau pelanggan',
      filters: [
        ...(cashiers.length > 1 ? [{ key: 'cashierId', label: 'Kasir', options: cashiers }] : []),
        { key: 'method', label: 'Metode', options: Object.entries(PAY_METHODS), match: (t, v) => t.payments?.some(p => p.method === v) },
        { key: 'status', label: 'Status', options: Object.entries(TX_STATUS) },
      ],
      columns: [
        { key: 'number', label: 'Nomor', cls: 'mono' },
        { key: 'createdAt', label: 'Waktu', render: t => fmtDateTime(t.createdAt) },
        { key: 'cashierName', label: 'Kasir' },
        { key: 'customerName', label: 'Pelanggan', render: t => t.customerName || 'Umum' },
        { key: 'pay', label: 'Pembayaran', render: methods, sortValue: methods },
        { key: 'total', label: 'Total', align: 'right', render: t => rupiah(t.total) },
        { key: 'status', label: 'Status', render: t => statusBadge(t.status) },
      ],
      emptyTitle: 'Belum ada transaksi di periode ini',
      rowActions: () => html`${actionBtn('view', 'eye', 'Lihat detail')}${can('transactions', 'print') && actionBtn('print', 'printer', 'Cetak ulang')}`,
      onAction: (act, t) => (act === 'view' ? detail(t) : printReceipt(t, { reprint: true })),
    });
  }

  function detail(tx) {
    const approvable = ['paid', 'pending', 'partial_refund'].includes(tx.status);
    openModal({
      title: tx.number, size: 'md',
      body: html`<p class="detail-meta">${statusBadge(tx.status)} ${tx.offline && html`<span class="status">Dibuat saat offline</span>`}</p>
        ${receiptPreview(tx)}
        ${tx.history?.length > 0 && html`<h3>Riwayat perubahan</h3><ul class="rows">${tx.history.map(h => html`<li><div><strong>${h.action}</strong><small>${fmtDateTime(h.at)}, ${h.byName}</small>${h.note && html`<small>${h.note}</small>`}</div></li>`)}</ul>`}`,
      footer: html`
        ${can('transactions', 'print') && html`<button type="button" class="btn" data-print>${icon('printer', 18)}Cetak ulang</button>`}
        ${tx.status === 'pending' && can('pos', 'create') && html`<button type="button" class="btn btn-primary" data-settle>Terima pembayaran</button>`}
        ${approvable && ['paid', 'pending'].includes(tx.status) && html`<button type="button" class="btn btn-danger" data-cancel>Batalkan</button>`}
        ${approvable && tx.status !== 'pending' && html`<button type="button" class="btn" data-refund>Retur / refund</button>`}
        <button type="button" class="btn" data-close>Tutup</button>`,
      onMount: (el, close) => {
        $('[data-print]', el)?.addEventListener('click', () => printReceipt(tx, { reprint: true }));
        $('[data-settle]', el)?.addEventListener('click', () => { close(); settlePending(tx); });
        $('[data-cancel]', el)?.addEventListener('click', () => { close(); cancel(tx); });
        $('[data-refund]', el)?.addEventListener('click', () => { close(); refund(tx); });
      },
    });
  }

  async function settlePending(tx) {
    const shiftId = await drawerShift();
    openPayment({
      total: tx.total, title: `Terima pembayaran ${tx.number}`, allowPending: false,
      onSubmit: async payments => {
        await confirmPayment(tx, payments, shiftId);
        toast('Pembayaran diterima.');
        load();
      },
    });
  }

  // Kolom otorisasi muncul hanya bila pengguna ini tidak punya izin "Setujui".
  const authFields = () => (can('transactions', 'approve') ? [] : [
    { type: 'heading', label: 'Otorisasi atasan' },
    { name: 'identifier', label: 'Email atau username atasan', required: true, wide: true },
    { name: 'password', label: 'Password atasan', type: 'password', required: true, wide: true },
  ]);
  const authorized = (d, run) => (can('transactions', 'approve') ? run(undefined) : withSupervisor(d, run));

  async function cancel(tx) {
    const shiftId = await drawerShift();
    formModal({
      title: `Batalkan ${tx.number}`, size: 'sm', submitText: 'Batalkan transaksi',
      fields: [
        { name: 'reason', label: 'Alasan pembatalan', type: 'textarea', required: true, wide: true, maxlength: 200 },
        ...authFields(),
      ],
      onSubmit: async d => {
        const ok = await confirmDialog({ title: 'Batalkan transaksi?', message: `Stok dikembalikan dan ${rupiah(tx.status === 'paid' ? tx.total : 0)} dikembalikan ke pelanggan.`, danger: true, confirmText: 'Ya, batalkan' });
        if (!ok) return { errors: {} };
        await authorized(d, actor => cancelSale(tx, d.reason, { actor, shiftId }));
        toast('Transaksi dibatalkan.');
        load();
      },
    });
  }

  async function refund(tx) {
    const shiftId = await drawerShift();
    const done = tx.refunded?.qtyByKey || {};
    const rows = tx.items.filter(i => i.qty - (done[i.key] || 0) > 0);
    const read = form => Object.fromEntries(rows.map((i, n) => [i.key, Number(form.querySelector(`[data-ret="${n}"]`).value) || 0]));
    formModal({
      title: `Retur ${tx.number}`, submitText: 'Proses refund',
      fields: [
        { type: 'custom', render: () => html`<div class="lines-edit">${rows.map((i, n) => html`<label class="line-edit">
            <span>${i.name}<small>${rupiah(lineNet(i) / i.qty)} per barang, sisa ${num(i.qty - (done[i.key] || 0))}</small></span>
            <input type="number" inputmode="decimal" min="0" max="${i.qty - (done[i.key] || 0)}" step="any" value="0" data-ret="${n}" aria-label="Jumlah retur ${i.name}">
          </label>`)}<p class="pay-result"><span>Jumlah refund</span><strong data-quote>${rupiah(0)}</strong></p></div>` },
        { name: 'method', label: 'Uang dikembalikan lewat', type: 'select', options: Object.entries(PAY_METHODS), wide: true },
        { name: 'restock', label: 'Kembalikan barang ke stok', type: 'checkbox' },
        { name: 'reason', label: 'Alasan retur', type: 'textarea', required: true, wide: true, maxlength: 200 },
        ...authFields(),
      ],
      values: { method: tx.payments?.[0]?.method || 'cash', restock: true },
      onMount: form => form.addEventListener('input', () => {
        form.querySelector('[data-quote]').textContent = rupiah(refundQuote(tx, read(form)).amount);
      }),
      onSubmit: async (d, form) => {
        const qty = read(form);
        const quote = refundQuote(tx, qty);
        if (!quote.lines.length) throw new Error('Isi jumlah barang yang diretur.');
        const ok = await confirmDialog({ title: 'Proses refund?', message: `${rupiah(quote.amount)} dikembalikan lewat ${PAY_METHODS[d.method]}.`, danger: true, confirmText: 'Ya, refund' });
        if (!ok) return { errors: {} };
        await authorized(d, actor => refundSale(tx, qty, { method: d.method, restockItems: d.restock, reason: d.reason, actor, shiftId }));
        toast('Refund tercatat.');
        load();
      },
    });
  }

  bindExport(root, () => ({
    title: 'Transaksi', subtitle: getRange().label,
    columns: ['Nomor', 'Waktu', 'Kasir', 'Pelanggan', 'Pembayaran', 'Subtotal', 'Diskon', 'Pajak', 'Total', 'Status'].map(label => ({ label })),
    rows: (table?.current() || []).map(t => [t.number, fmtDateTime(t.createdAt), t.cashierName, t.customerName || 'Umum', methods(t), t.subtotal, t.discount, t.tax, t.total, TX_STATUS[t.status]]),
  }));
  await load();
}
