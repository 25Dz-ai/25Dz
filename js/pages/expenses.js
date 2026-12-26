// Pengeluaran operasional per cabang dengan foto bukti bayar.
import { html, render, $, delegate } from '../lib/dom.js';
import { state, branch } from '../core/state.js';
import { can } from '../core/permissions.js';
import { fetchExpenses, saveExpense, removeExpense } from '../services/expenses.js';
import { EXPENSE_CATEGORIES } from '../config/app.js';
import { rupiah, fmtDate, dateKey, dayStart } from '../lib/format.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { rangeFilter } from '../ui/range.js';
import { formModal } from '../ui/form.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { loading, errorText, errorState } from '../ui/states.js';
import { exportButtons, bindExport } from '../ui/export.js';
import { icon } from '../ui/icons.js';

export default async function expenses(root) {
  const branchId = state.branchId;
  let list = [], table = null, token = 0;

  render(root, html`<p class="muted">Cabang: ${branch()?.name}</p>
    <div class="page-head">
      <div data-range></div>
      ${can('expenses', 'create') && html`<button type="button" class="btn btn-primary" data-new>${icon('plus', 18)}Catat pengeluaran</button>`}
      ${can('expenses', 'export') && exportButtons()}
    </div>
    <p class="summary-line" data-total></p>
    <div data-host></div>`);
  const host = $('[data-host]', root);
  const getRange = rangeFilter($('[data-range]', root), { initial: 'month', onChange: () => load() });

  async function load() {
    const mine = ++token;
    render(host, loading());
    $('[data-total]', root).textContent = '';
    const r = getRange();
    try { list = await fetchExpenses([branchId], r.from, r.to); }
    catch (err) {
      if (mine !== token) return;
      render(host, errorState(err));
      $('[data-retry]', host).addEventListener('click', load);
      return;
    }
    if (mine !== token) return;
    $('[data-total]', root).textContent = `Total ${r.label.toLowerCase()}: ${rupiah(list.reduce((a, e) => a + e.amount, 0))}`;
    const fresh = document.createElement('div');
    host.replaceChildren(fresh);
    table = dataTable(fresh, {
      rows: list,
      searchKeys: ['name', 'note', 'userName'], searchPlaceholder: 'Cari nama atau keterangan',
      filters: [{ key: 'category', label: 'Kategori', options: EXPENSE_CATEGORIES.map(c => [c, c]) }],
      columns: [
        { key: 'at', label: 'Tanggal', render: e => fmtDate(e.at) },
        { key: 'name', label: 'Pengeluaran', render: e => html`${e.name}${e.source === 'shift' && html` <span class="status">Kas shift</span>`}` },
        { key: 'category', label: 'Kategori' },
        { key: 'userName', label: 'Dicatat oleh' },
        { key: 'amount', label: 'Nominal', align: 'right', render: e => rupiah(e.amount) },
      ],
      emptyTitle: 'Belum ada pengeluaran di periode ini',
      rowActions: e => html`${e.receipt && actionBtn('proof', 'receipt', 'Lihat bukti')}${can('expenses', 'edit') && e.source !== 'shift' && actionBtn('edit', 'edit', 'Ubah')}${can('expenses', 'delete') && actionBtn('delete', 'trash', 'Hapus')}`,
      onAction: (act, e) => ({ proof, edit: form, delete: remove })[act](e),
    });
  }

  function proof(e) {
    openModal({ title: `Bukti: ${e.name}`, body: html`<img class="proof" src="${e.receipt}" alt="Bukti pembayaran ${e.name}">`, footer: html`<button type="button" class="btn" data-close>Tutup</button>` });
  }

  async function remove(e) {
    const extra = e.source === 'shift' ? ' Catatan kas di shift tetap ada.' : '';
    if (!(await confirmDialog({ title: 'Hapus pengeluaran?', message: `${e.name}, ${rupiah(e.amount)}.${extra}`, danger: true, confirmText: 'Hapus' }))) return;
    try { await removeExpense(e); toast('Pengeluaran dihapus.'); load(); }
    catch (err) { toast(errorText(err), 'error'); }
  }

  function form(e) {
    formModal({
      title: e ? 'Ubah pengeluaran' : 'Catat pengeluaran',
      fields: [
        { name: 'name', label: 'Nama pengeluaran', required: true, maxlength: 80 },
        { name: 'category', label: 'Kategori', type: 'select', options: EXPENSE_CATEGORIES.map(c => [c, c]) },
        { name: 'amount', label: 'Nominal (Rp)', type: 'money', required: true, min: 1 },
        { name: 'date', label: 'Tanggal', type: 'date', required: true },
        { name: 'note', label: 'Keterangan', type: 'textarea', wide: true, maxlength: 200 },
        { name: 'receipt', label: 'Foto bukti pembayaran', type: 'image', wide: true, imageMax: 1000, imageChars: 180000 },
      ],
      values: e ? { ...e, date: dateKey(e.at) } : { category: EXPENSE_CATEGORIES[0], date: dateKey() },
      onSubmit: async ({ date, ...d }) => {
        if (date > dateKey()) return { errors: { date: 'Tanggal tidak boleh di masa depan' } };
        const at = e && date === dateKey(e.at) ? e.at : date === dateKey() ? Date.now() : dayStart(date) + 12 * 3600000;
        const res = await saveExpense(branchId, { ...d, amount: Math.round(d.amount), at }, e);
        toast(res.queued ? 'Tersimpan di perangkat, dikirim saat online.' : 'Pengeluaran tersimpan.');
        load();
      },
    });
  }

  delegate(root, 'click', '[data-new]', () => form(null));
  bindExport(root, () => ({
    title: 'Pengeluaran', subtitle: `${state.settings.name}, ${branch()?.name}, ${getRange().label}`,
    columns: [...['Tanggal', 'Pengeluaran', 'Kategori', 'Dicatat oleh', 'Keterangan'].map(label => ({ label })), { label: 'Nominal', type: 'money' }],
    rows: (table?.current() || []).map(e => [fmtDate(e.at), e.name, e.category, e.userName, e.note || '', e.amount]),
    footer: [`Total: ${rupiah((table?.current() || []).reduce((a, e) => a + e.amount, 0))}`],
  }));
  await load();
}
