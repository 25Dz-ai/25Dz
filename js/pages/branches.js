// Cabang: tambah, ubah, nonaktifkan, hapus cabang yang masih kosong.
import { html, render, $, delegate } from '../lib/dom.js';
import { state, on } from '../core/state.js';
import { can, allBranches } from '../core/permissions.js';
import { saveBranch, removeBranch } from '../services/admin.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { formModal } from '../ui/form.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { errorText } from '../ui/states.js';
import { icon } from '../ui/icons.js';

const inBranch = b => allBranches() || state.profile.branchIds.includes(b.id);
const lastActive = b => b.active !== false && state.branches.filter(x => x.active !== false).length <= 1;

export default async function branches(root) {
  render(root, html`<div class="page-head">
      ${can('branches', 'create') && html`<button type="button" class="btn btn-primary" data-new>${icon('plus', 18)}Tambah cabang</button>`}
    </div><div data-table></div>`);

  function form(b) {
    formModal({
      title: b ? `Ubah ${b.name}` : 'Cabang baru',
      fields: [
        { name: 'name', label: 'Nama cabang', required: true, maxlength: 60 },
        { name: 'code', label: 'Kode (dipakai di nomor transaksi)', required: true, pattern: /^[A-Za-z0-9]{2,6}$/, patternText: 'Isi 2 sampai 6 huruf atau angka' },
        { name: 'address', label: 'Alamat (tercetak di struk)', type: 'textarea', wide: true, maxlength: 200 },
        { name: 'phone', label: 'Telepon', type: 'tel', pattern: /^[0-9+ -]{6,20}$/, patternText: 'Isi 6 sampai 20 angka' },
        { name: 'active', label: 'Cabang aktif', type: 'checkbox' },
      ],
      values: b ? { ...b, active: b.active !== false } : { active: true },
      onSubmit: async d => {
        const code = d.code.toUpperCase();
        if (state.branches.some(x => x.id !== b?.id && x.code === code)) return { errors: { code: 'Kode sudah dipakai cabang lain' } };
        if (b && !d.active && lastActive(b)) return { errors: { active: 'Minimal satu cabang harus aktif' } };
        const res = await saveBranch({ ...d, code }, b);
        toast(res.queued ? 'Tersimpan di perangkat, dikirim saat online.' : 'Cabang tersimpan.');
      },
    });
  }

  const table = dataTable($('[data-table]', root), {
    rows: state.branches,
    searchKeys: ['name', 'code', 'address'], searchPlaceholder: 'Cari cabang',
    columns: [
      { key: 'name', label: 'Cabang' },
      { key: 'code', label: 'Kode', cls: 'mono' },
      { key: 'address', label: 'Alamat', render: b => b.address || '-' },
      { key: 'phone', label: 'Telepon', render: b => b.phone || '-' },
      { key: 'active', label: 'Status', render: b => html`<span class="status ${b.active !== false ? 'status-paid' : 'status-cancelled'}">${b.active !== false ? 'Aktif' : 'Nonaktif'}</span>` },
    ],
    emptyTitle: 'Belum ada cabang',
    rowActions: b => html`${can('branches', 'edit') && inBranch(b) && actionBtn('edit', 'edit', 'Ubah')}${can('branches', 'delete') && actionBtn('delete', 'trash', 'Hapus')}`,
    onAction: async (act, b) => {
      if (act === 'edit') return form(b);
      if (lastActive(b) || state.branches.length <= 1) return toast('Minimal satu cabang harus ada dan aktif.', 'error');
      if (!(await confirmDialog({ title: `Hapus cabang ${b.name}?`, message: 'Hanya cabang tanpa transaksi dan stok yang bisa dihapus.', danger: true, confirmText: 'Hapus' }))) return;
      try { await removeBranch(b); toast('Cabang dihapus.'); }
      catch (e) { toast(errorText(e), 'error'); }
    },
  });

  delegate(root, 'click', '[data-new]', () => form(null));
  return on('change', path => { if (path === 'branches') table.setRows(state.branches); });
}
