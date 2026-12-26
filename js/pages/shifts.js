// Shift kas: status berjalan, kas masuk/keluar, tutup shift, laporan.
import { html, render, $, delegate } from '../lib/dom.js';
import { state, branch } from '../core/state.js';
import { can } from '../core/permissions.js';
import { currentShift, openShift, addCash, recap, closeShift, listShifts } from '../services/shifts.js';
import { rupiah, fmtDateTime, num } from '../lib/format.js';
import { PAY_METHODS } from '../config/app.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { formModal } from '../ui/form.js';
import { empty, errorText } from '../ui/states.js';
import { toast } from '../ui/toast.js';
import { printBlocks } from '../printer/index.js';

const CASH_TYPES = { in: 'Kas masuk', out: 'Kas keluar', expense: 'Pengeluaran' };

const summaryRows = r => [
  ['Modal awal', r.opening], ['Penjualan tunai', r.cashSales], ['Refund tunai', -r.cashRefunds],
  ['Kas masuk', r.cashIn], ['Kas keluar', -r.cashOut], ['Pengeluaran kas', -r.expenses],
];

const summary = r => html`<dl class="ledger">
  ${summaryRows(r).map(([l, v]) => html`<div><dt>${l}</dt><dd>${rupiah(v)}</dd></div>`)}
  <div class="grand"><dt>Kas seharusnya</dt><dd>${rupiah(r.expected)}</dd></div>
</dl>`;

const methodRows = byMethod => Object.entries(byMethod || {});

function shiftBlocks(s, r) {
  const pair = (left, right, bold) => ({ type: 'pair', left, right, bold });
  return [
    { type: 'text', value: state.settings.name, align: 'center', bold: true },
    { type: 'text', value: 'LAPORAN SHIFT', align: 'center' },
    { type: 'hr', char: '=' },
    { type: 'text', value: `Kasir: ${s.cashierName}` },
    { type: 'text', value: `Buka: ${fmtDateTime(s.openedAt)}` },
    { type: 'text', value: s.closedAt ? `Tutup: ${fmtDateTime(s.closedAt)}` : 'Belum ditutup' },
    { type: 'hr' },
    pair('Transaksi', num(r.txCount)), pair('Total penjualan', rupiah(r.salesTotal)),
    ...methodRows(r.byMethod).map(([m, v]) => pair(`  ${PAY_METHODS[m]}`, rupiah(v))),
    { type: 'hr' },
    ...summaryRows(r).map(([l, v]) => pair(l, rupiah(v))),
    pair('Kas seharusnya', rupiah(r.expected), true),
    ...(s.status === 'closed' ? [pair('Kas aktual', rupiah(s.actual)), pair('Selisih', rupiah(s.diff), true)] : []),
  ];
}

export default async function shifts(root) {
  render(root, html`<section data-current></section><section><h2>Riwayat shift</h2><div data-history></div></section>`);
  let current = null;

  async function load() {
    current = await currentShift();
    await Promise.all([drawCurrent(), drawHistory()]);
  }

  async function drawCurrent() {
    const box = $('[data-current]', root);
    if (!current) {
      render(box, html`<div class="panel">${empty('Tidak ada shift berjalan', `Cabang aktif: ${branch()?.name || '-'}`,
        can('shifts', 'create') ? html`<button type="button" class="btn btn-primary" data-open>Buka shift</button>` : '')}</div>`);
      return;
    }
    const r = await recap(current);
    current.recapNow = r;
    const where = state.branches.find(b => b.id === current.branchId)?.name;
    render(box, html`<div class="panel">
      <div class="panel-head"><div><h2>Shift berjalan</h2><p>${current.cashierName}, ${where}, sejak ${fmtDateTime(current.openedAt)}</p></div>
        <div class="row-actions">
          ${can('shifts', 'create') && html`<button type="button" class="btn" data-cash>Catat kas masuk / keluar</button>`}
          ${can('shifts', 'edit') && html`<button type="button" class="btn btn-primary" data-closeshift>Tutup shift</button>`}
          <button type="button" class="btn" data-print-current>Cetak rekap</button>
          ${can('shifts', 'approve') && html`<button type="button" class="btn-link" data-force>Buka shift baru tanpa menutup</button>`}
        </div></div>
      <div class="two-col">
        <div>${summary(r)}</div>
        <div><dl class="ledger">
          <div><dt>Transaksi</dt><dd>${num(r.txCount)}</dd></div>
          <div><dt>Total penjualan</dt><dd>${rupiah(r.salesTotal)}</dd></div>
          ${methodRows(r.byMethod).map(([m, v]) => html`<div><dt>${PAY_METHODS[m]}</dt><dd>${rupiah(v)}</dd></div>`)}
        </dl>
        ${r.moves.length > 0 && html`<h3>Catatan kas</h3><ul class="rows">${r.moves.map(m => html`<li><div><strong>${CASH_TYPES[m.type]}: ${rupiah(m.amount)}</strong><small>${m.note}</small><small>${fmtDateTime(m.at)}, ${m.userName}</small></div></li>`)}</ul>`}</div>
      </div>
    </div>`);
  }

  function open(force) {
    formModal({
      title: 'Buka shift', size: 'sm', submitText: 'Buka shift',
      fields: [{ name: 'opening', label: 'Modal awal kas (Rp)', type: 'money', required: true, wide: true, emptyValue: '' }],
      onSubmit: async d => { await openShift(Math.round(d.opening), { force }); toast('Shift dibuka.'); load(); },
    });
  }

  function cash() {
    formModal({
      title: 'Catat kas', size: 'sm',
      fields: [
        { name: 'type', label: 'Jenis', type: 'select', options: Object.entries(CASH_TYPES), wide: true },
        { name: 'amount', label: 'Nominal (Rp)', type: 'money', required: true, min: 1, wide: true },
        { name: 'note', label: 'Keterangan', required: true, wide: true, maxlength: 120 },
      ],
      onSubmit: async d => { await addCash(current, { ...d, amount: Math.round(d.amount) }); toast('Kas dicatat.'); load(); },
    });
  }

  function close(shift) {
    openModal({
      title: 'Tutup shift', size: 'sm',
      body: html`<form id="close-form" novalidate>
        ${summary(shift.recapNow)}
        <label class="field"><span>Uang tunai yang dihitung di laci (Rp)</span><input type="number" inputmode="numeric" min="0" name="actual" required></label>
        <p class="pay-result" data-diff aria-live="polite"></p>
        <label class="field"><span>Catatan</span><input name="note" maxlength="200"></label>
        <p class="form-error" role="alert" hidden></p></form>`,
      footer: html`<button type="button" class="btn" data-close>Batal</button><button type="submit" form="close-form" class="btn btn-primary">Tutup shift</button>`,
      onMount: (el, done) => {
        const form = $('form', el);
        const box = $('.form-error', el);
        form.elements.actual.addEventListener('input', () => {
          const diff = Number(form.elements.actual.value) - shift.recapNow.expected;
          render($('[data-diff]', el), html`<span>Selisih</span><strong class="${diff !== 0 && 'text-danger'}">${rupiah(diff)}</strong>`);
        });
        form.elements.actual.focus();
        form.addEventListener('submit', async e => {
          e.preventDefault();
          box.hidden = true;
          const value = form.elements.actual.value;
          if (value === '' || Number(value) < 0) { box.textContent = 'Isi jumlah uang yang dihitung.'; box.hidden = false; return; }
          if (!(await confirmDialog({ title: 'Tutup shift sekarang?', message: 'Shift yang sudah ditutup tidak bisa diubah.' }))) return;
          try {
            const r = await closeShift(shift, Math.round(Number(value)), form.elements.note.value.trim());
            done();
            toast(r.diff ? `Shift ditutup. Selisih ${rupiah(r.diff)}.` : 'Shift ditutup, kas cocok.', r.diff ? 'error' : 'ok');
            load();
          } catch (err) { box.textContent = errorText(err); box.hidden = false; }
        });
      },
    });
  }

  async function drawHistory() {
    const list = await listShifts(state.branchId);
    const host = document.createElement('div');
    $('[data-history]', root).replaceChildren(host);
    dataTable(host, {
      rows: list,
      searchKeys: ['cashierName'], searchPlaceholder: 'Cari nama kasir',
      columns: [
        { key: 'openedAt', label: 'Dibuka', render: s => fmtDateTime(s.openedAt) },
        { key: 'closedAt', label: 'Ditutup', render: s => (s.closedAt ? fmtDateTime(s.closedAt) : 'Masih berjalan') },
        { key: 'cashierName', label: 'Kasir' },
        { key: 'expected', label: 'Seharusnya', align: 'right', render: s => (s.status === 'closed' ? rupiah(s.expected) : '-') },
        { key: 'actual', label: 'Aktual', align: 'right', render: s => (s.status === 'closed' ? rupiah(s.actual) : '-') },
        { key: 'diff', label: 'Selisih', align: 'right', render: s => (s.status === 'closed' ? html`<span class="${s.diff !== 0 && 'text-danger'}">${rupiah(s.diff)}</span>` : '-') },
      ],
      emptyTitle: 'Belum ada riwayat shift',
      rowActions: () => actionBtn('view', 'eye', 'Lihat laporan shift'),
      onAction: (a, s) => report(s),
    });
  }

  async function report(s) {
    const r = s.status === 'closed' ? { ...s.recap, expected: s.expected } : await recap(s);
    openModal({
      title: `Shift ${s.cashierName}`, size: 'sm',
      body: html`<p>${fmtDateTime(s.openedAt)} sampai ${s.closedAt ? fmtDateTime(s.closedAt) : 'sekarang'}</p>
        ${summary(r)}
        ${s.status === 'closed' && html`<dl class="ledger"><div><dt>Kas aktual</dt><dd>${rupiah(s.actual)}</dd></div><div><dt>Selisih</dt><dd>${rupiah(s.diff)}</dd></div></dl>`}
        ${s.note && html`<p>Catatan: ${s.note}</p>`}`,
      footer: html`<button type="button" class="btn" data-print>Cetak</button>
        ${s.status === 'open' && can('shifts', 'approve') && html`<button type="button" class="btn btn-primary" data-closeother>Tutup shift ini</button>`}
        <button type="button" class="btn" data-close>Selesai</button>`,
      onMount: (el, done) => {
        $('[data-print]', el).addEventListener('click', () => printBlocks(shiftBlocks(s, r)).catch(e => toast(errorText(e), 'error')));
        $('[data-closeother]', el)?.addEventListener('click', () => { done(); close({ ...s, recapNow: r }); });
      },
    });
  }

  delegate(root, 'click', '[data-open]', () => open(false));
  delegate(root, 'click', '[data-force]', () => open(true));
  delegate(root, 'click', '[data-cash]', cash);
  delegate(root, 'click', '[data-closeshift]', () => close(current));
  delegate(root, 'click', '[data-print-current]', () => printBlocks(shiftBlocks(current, current.recapNow)).catch(e => toast(errorText(e), 'error')));
  await load();
}
