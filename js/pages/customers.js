// Pelanggan: data, keanggotaan, poin, riwayat belanja.
import { html, render, $, delegate } from '../lib/dom.js';
import { state } from '../core/state.js';
import { can } from '../core/permissions.js';
import { refresh } from '../core/router.js';
import { watchCustomers, saveCustomer, removeCustomer, purchaseHistory, MEMBER_LABELS } from '../services/customers.js';
import { rupiah, num, fmtDate, fmtDateTime } from '../lib/format.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { formModal } from '../ui/form.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { loading, errorText, errorState, empty } from '../ui/states.js';
import { exportButtons, bindExport } from '../ui/export.js';
import { icon } from '../ui/icons.js';
import { statusBadge } from './transactions.js';

const memberRate = m => (m === 'gold' ? state.settings.member.gold : m === 'silver' ? state.settings.member.silver : 0);
const tier = c => MEMBER_LABELS[c.member || 'none'];

export default async function customers(root) {
  let list = [], table = null;
  render(root, html`<div class="page-head">
      ${can('customers', 'create') && html`<button type="button" class="btn btn-primary" data-new>${icon('plus', 18)}Tambah pelanggan</button>`}
      ${can('customers', 'export') && exportButtons(['csv', 'xlsx'])}
    </div><div data-host></div>`);
  const host = $('[data-host]', root);
  render(host, loading());

  function form(c) {
    const memberField = {
      name: 'member', label: 'Keanggotaan', type: 'select',
      options: Object.entries(MEMBER_LABELS).map(([k, l]) => [k, k === 'none' ? l : `${l} (diskon ${num(memberRate(k))}%)`]),
    };
    formModal({
      title: c ? 'Ubah pelanggan' : 'Pelanggan baru',
      fields: [
        { name: 'name', label: 'Nama', required: true, maxlength: 60 },
        { name: 'phone', label: 'Nomor telepon', type: 'tel', pattern: /^[0-9+ -]{6,20}$/, patternText: 'Isi 6 sampai 20 angka' },
        { name: 'email', label: 'Email', type: 'email' },
        ...(can('customers', 'edit') ? [memberField] : []),
        { name: 'address', label: 'Alamat', type: 'textarea', wide: true, maxlength: 200 },
      ],
      values: c ? { ...c, member: c.member || 'none' } : { member: 'none' },
      onSubmit: async d => {
        if (d.phone && list.some(x => x.id !== c?.id && x.phone === d.phone)) return { errors: { phone: 'Nomor ini sudah dipakai pelanggan lain' } };
        const res = await saveCustomer(d, c);
        toast(res.queued ? 'Tersimpan di perangkat, dikirim saat online.' : 'Pelanggan tersimpan.');
      },
    });
  }

  async function loadHistory(c, box) {
    if (!can('transactions', 'view') && !can('reports', 'view')) return void render(box, empty('Role Anda tidak punya izin melihat transaksi.'));
    render(box, loading());
    try {
      const txs = await purchaseHistory(c.id);
      if (!box.isConnected) return;
      render(box, txs.length ? html`<div class="table-wrap"><table class="table">
          <thead><tr><th scope="col">Nomor</th><th scope="col">Waktu</th><th scope="col">Cabang</th><th scope="col" class="num">Total</th><th scope="col">Status</th></tr></thead>
          <tbody>${txs.slice(0, 50).map(t => html`<tr><td data-label="Nomor" class="mono">${t.number}</td><td data-label="Waktu">${fmtDateTime(t.createdAt)}</td><td data-label="Cabang">${t.branchName}</td><td data-label="Total" class="num">${rupiah(t.total)}</td><td data-label="Status">${statusBadge(t.status)}</td></tr>`)}</tbody>
        </table></div>${txs.length > 50 && html`<p class="muted">Menampilkan 50 transaksi terbaru dari ${num(txs.length)}.</p>`}`
        : empty('Belum ada transaksi'));
    } catch (err) {
      render(box, errorState(err));
      $('[data-retry]', box).addEventListener('click', () => loadHistory(c, box));
    }
  }

  function detail(c) {
    openModal({
      title: c.name, size: 'lg',
      body: html`<dl class="info">
          <div><dt>Telepon</dt><dd>${c.phone || '-'}</dd></div>
          <div><dt>Email</dt><dd>${c.email || '-'}</dd></div>
          <div><dt>Alamat</dt><dd>${c.address || '-'}</dd></div>
          <div><dt>Keanggotaan</dt><dd>${tier(c)}${memberRate(c.member) > 0 && `, diskon ${num(memberRate(c.member))}%`}</dd></div>
          <div><dt>Bergabung</dt><dd>${fmtDate(c.joinedAt)}</dd></div>
          <div><dt>Total belanja</dt><dd>${rupiah(c.totalSpent)} dari ${num(c.txCount)} transaksi</dd></div>
          <div><dt>Poin</dt><dd>${num(c.points)}${state.settings.loyalty.enabled && ` (senilai ${rupiah((c.points || 0) * state.settings.loyalty.pointValue)})`}</dd></div>
        </dl>
        <h3>Riwayat belanja</h3><div data-history></div>`,
      footer: html`<button type="button" class="btn" data-close>Tutup</button>`,
      onMount: el => loadHistory(c, $('[data-history]', el)),
    });
  }

  function build() {
    table = dataTable(host, {
      rows: list,
      searchKeys: ['name', 'phone', 'email'], searchPlaceholder: 'Cari nama, telepon, atau email',
      filters: [{ key: 'member', label: 'Keanggotaan', options: Object.entries(MEMBER_LABELS), match: (c, v) => (c.member || 'none') === v }],
      columns: [
        { key: 'name', label: 'Nama' },
        { key: 'phone', label: 'Telepon', render: c => c.phone || '-' },
        { key: 'member', label: 'Keanggotaan', render: tier, sortValue: tier },
        { key: 'txCount', label: 'Transaksi', align: 'right', render: c => num(c.txCount) },
        { key: 'totalSpent', label: 'Total belanja', align: 'right', render: c => rupiah(c.totalSpent) },
        { key: 'points', label: 'Poin', align: 'right', render: c => num(c.points) },
        { key: 'joinedAt', label: 'Bergabung', render: c => fmtDate(c.joinedAt) },
      ],
      emptyTitle: 'Belum ada pelanggan', emptyText: 'Data pelanggan dipakai untuk diskon member, poin, dan riwayat belanja.',
      rowActions: () => html`${actionBtn('view', 'eye', 'Lihat riwayat')}${can('customers', 'edit') && actionBtn('edit', 'edit', 'Ubah')}${can('customers', 'delete') && actionBtn('delete', 'trash', 'Hapus')}`,
      onAction: async (act, c) => {
        if (act === 'view') return detail(c);
        if (act === 'edit') return form(c);
        if (!(await confirmDialog({ title: `Hapus ${c.name}?`, message: 'Pelanggan disembunyikan dari daftar. Riwayat transaksinya tetap ada.', danger: true, confirmText: 'Hapus' }))) return;
        try { await removeCustomer(c); toast('Pelanggan dihapus.'); }
        catch (e) { toast(errorText(e), 'error'); }
      },
    });
  }

  delegate(root, 'click', '[data-new]', () => form(null));
  bindExport(root, () => ({
    title: 'Pelanggan', subtitle: state.settings.name,
    columns: [...['Nama', 'Telepon', 'Email', 'Alamat', 'Keanggotaan'].map(label => ({ label })),
      { label: 'Poin', type: 'number' }, { label: 'Total belanja', type: 'money' }, { label: 'Transaksi', type: 'number' }, { label: 'Bergabung' }],
    rows: (table?.current() || []).map(c => [c.name, c.phone || '', c.email || '', c.address || '', tier(c), c.points || 0, c.totalSpent || 0, c.txCount || 0, fmtDate(c.joinedAt)]),
  }));

  return watchCustomers(l => {
    list = l;
    if (table) table.setRows(list); else build();
  }, err => {
    render(host, errorState(err));
    $('[data-retry]', host).addEventListener('click', refresh);
  });
}
