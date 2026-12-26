// Supplier: kontak dan rekap pembelian berikut sisa tagihannya.
import { html, render, $, delegate } from '../lib/dom.js';
import { can } from '../core/permissions.js';
import { refresh } from '../core/router.js';
import { watchSuppliers, saveSupplier, removeSupplier, supplierOrders, PO_STATUS, PAY_STATUS } from '../services/purchasing.js';
import { rupiah, fmtDate } from '../lib/format.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { formModal } from '../ui/form.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { loading, errorText, errorState, empty } from '../ui/states.js';
import { icon } from '../ui/icons.js';

// Tagihan dihitung untuk pesanan yang sudah disetujui atau sudah diterima.
const owed = o => (['ordered', 'received'].includes(o.status) ? Math.max(0, o.total - (o.paidAmount || 0)) : 0);

export default async function suppliers(root) {
  let list = [], table = null;
  render(root, html`<div class="page-head">
      ${can('suppliers', 'create') && html`<button type="button" class="btn btn-primary" data-new>${icon('plus', 18)}Tambah supplier</button>`}
    </div><div data-host></div>`);
  const host = $('[data-host]', root);
  render(host, loading());

  function form(s) {
    formModal({
      title: s ? 'Ubah supplier' : 'Supplier baru',
      fields: [
        { name: 'name', label: 'Nama supplier', required: true, maxlength: 80 },
        { name: 'contact', label: 'Nama kontak', maxlength: 60 },
        { name: 'phone', label: 'Telepon', type: 'tel', pattern: /^[0-9+ -]{6,20}$/, patternText: 'Isi 6 sampai 20 angka' },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'address', label: 'Alamat', type: 'textarea', wide: true, maxlength: 200 },
        { name: 'note', label: 'Catatan', type: 'textarea', wide: true, maxlength: 200 },
      ],
      values: s || {},
      onSubmit: async d => {
        if (list.some(x => x.id !== s?.id && x.name.toLowerCase() === d.name.toLowerCase())) return { errors: { name: 'Supplier dengan nama ini sudah ada' } };
        const res = await saveSupplier(d, s);
        toast(res.queued ? 'Tersimpan di perangkat, dikirim saat online.' : 'Supplier tersimpan.');
      },
    });
  }

  async function loadOrders(s, box) {
    render(box, loading());
    try {
      const orders = await supplierOrders(s.id);
      if (!box.isConnected) return;
      const active = orders.filter(o => o.status !== 'cancelled');
      render(box, orders.length ? html`<p>Total pembelian ${rupiah(active.reduce((a, o) => a + o.total, 0))}. Sisa tagihan ${rupiah(orders.reduce((a, o) => a + owed(o), 0))}.</p>
        <div class="table-wrap"><table class="table">
          <thead><tr><th scope="col">Nomor</th><th scope="col">Tanggal</th><th scope="col">Cabang</th><th scope="col" class="num">Total</th><th scope="col">Status</th><th scope="col">Pembayaran</th></tr></thead>
          <tbody>${orders.map(o => html`<tr><td data-label="Nomor" class="mono">${o.number}</td><td data-label="Tanggal">${fmtDate(o.createdAt)}</td><td data-label="Cabang">${o.branchName}</td><td data-label="Total" class="num">${rupiah(o.total)}</td><td data-label="Status">${PO_STATUS[o.status]}</td><td data-label="Pembayaran">${PAY_STATUS[o.payStatus]}</td></tr>`)}</tbody>
        </table></div>` : empty('Belum ada pembelian dari supplier ini'));
    } catch (err) {
      render(box, errorState(err));
      $('[data-retry]', box).addEventListener('click', () => loadOrders(s, box));
    }
  }

  function detail(s) {
    openModal({
      title: s.name, size: 'lg',
      body: html`<dl class="info">
          <div><dt>Kontak</dt><dd>${s.contact || '-'}</dd></div>
          <div><dt>Telepon</dt><dd>${s.phone || '-'}</dd></div>
          <div><dt>Email</dt><dd>${s.email || '-'}</dd></div>
          <div><dt>Alamat</dt><dd>${s.address || '-'}</dd></div>
          <div><dt>Catatan</dt><dd>${s.note || '-'}</dd></div>
        </dl>
        <h3>Pembelian</h3><div data-orders></div>`,
      footer: html`<button type="button" class="btn" data-close>Tutup</button>`,
      onMount: el => loadOrders(s, $('[data-orders]', el)),
    });
  }

  function build() {
    table = dataTable(host, {
      rows: list,
      searchKeys: ['name', 'contact', 'phone'], searchPlaceholder: 'Cari supplier, kontak, atau telepon',
      columns: [
        { key: 'name', label: 'Supplier' },
        { key: 'contact', label: 'Kontak', render: s => s.contact || '-' },
        { key: 'phone', label: 'Telepon', render: s => s.phone || '-' },
        { key: 'email', label: 'Email', render: s => s.email || '-' },
      ],
      emptyTitle: 'Belum ada supplier', emptyText: 'Tambahkan supplier sebelum membuat pembelian.',
      rowActions: () => html`${can('purchases', 'view') && actionBtn('view', 'eye', 'Lihat pembelian')}${can('suppliers', 'edit') && actionBtn('edit', 'edit', 'Ubah')}${can('suppliers', 'delete') && actionBtn('delete', 'trash', 'Hapus')}`,
      onAction: async (act, s) => {
        if (act === 'view') return detail(s);
        if (act === 'edit') return form(s);
        if (!(await confirmDialog({ title: `Hapus ${s.name}?`, message: 'Supplier disembunyikan dari daftar. Catatan pembelian lama tetap ada.', danger: true, confirmText: 'Hapus' }))) return;
        try { await removeSupplier(s); toast('Supplier dihapus.'); }
        catch (e) { toast(errorText(e), 'error'); }
      },
    });
  }

  delegate(root, 'click', '[data-new]', () => form(null));
  return watchSuppliers(l => {
    list = l;
    if (table) table.setRows(list); else build();
  }, err => {
    render(host, errorState(err));
    $('[data-retry]', host).addEventListener('click', refresh);
  });
}
