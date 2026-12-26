import { html, render, $, delegate } from '../lib/dom.js';
import { on } from '../core/state.js';
import { can } from '../core/permissions.js';
import { initials } from '../lib/format.js';
import { watchCatalog, allCategories, allProducts, saveCategory, removeCategory } from '../services/catalog.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { formModal } from '../ui/form.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { errorText } from '../ui/states.js';
import { icon } from '../ui/icons.js';

export default async function categories(root) {
  await watchCatalog();
  render(root, html`<div class="page-head">${can('categories', 'create') && html`<button type="button" class="btn btn-primary" data-new>${icon('plus', 18)}Tambah kategori</button>`}</div><div data-table></div>`);
  const count = c => allProducts().filter(p => p.categoryId === c.id).length;

  function form(c) {
    formModal({
      title: c ? `Ubah ${c.name}` : 'Kategori baru', size: 'sm',
      fields: [
        { name: 'name', label: 'Nama kategori', required: true, wide: true, maxlength: 40 },
        { name: 'sort', label: 'Urutan tampil (kecil lebih dulu)', type: 'number', wide: true },
        { name: 'image', label: 'Ikon atau gambar', type: 'image', wide: true, imageMax: 96, imageChars: 8000 },
        { name: 'active', label: 'Tampil di kasir', type: 'checkbox' },
      ],
      values: c ? { ...c, active: c.active !== false } : { sort: 0, active: true },
      onSubmit: async d => {
        if (allCategories().some(x => x.id !== c?.id && x.name.toLowerCase() === d.name.toLowerCase())) return { errors: { name: 'Nama kategori sudah ada' } };
        await saveCategory(d, c);
        toast(c ? 'Kategori diperbarui.' : 'Kategori ditambahkan.');
      },
    });
  }

  const table = dataTable($('[data-table]', root), {
    rows: allCategories(),
    searchKeys: ['name'], searchPlaceholder: 'Cari kategori',
    columns: [
      { key: 'name', label: 'Kategori', render: c => html`<div class="cell-product">${c.image ? html`<img src="${c.image}" alt="">` : html`<span class="noimg" aria-hidden="true">${initials(c.name)}</span>`}<strong>${c.name}</strong></div>` },
      { key: 'count', label: 'Jumlah produk', align: 'right', render: count, sortValue: count },
      { key: 'sort', label: 'Urutan', align: 'right', render: c => c.sort || 0 },
      { key: 'active', label: 'Status', render: c => html`<span class="status ${c.active !== false ? 'status-paid' : ''}">${c.active !== false ? 'Aktif' : 'Nonaktif'}</span>` },
    ],
    emptyTitle: 'Belum ada kategori', emptyText: 'Kategori dipakai untuk mengelompokkan produk di layar kasir.',
    rowActions: () => html`${can('categories', 'edit') && actionBtn('edit', 'edit', 'Ubah')}${can('categories', 'delete') && actionBtn('delete', 'trash', 'Hapus')}`,
    onAction: async (act, c) => {
      if (act === 'edit') return form(c);
      if (!(await confirmDialog({ title: `Hapus kategori ${c.name}?`, message: 'Tindakan ini tidak bisa dibatalkan.', danger: true, confirmText: 'Hapus' }))) return;
      try { await removeCategory(c); toast('Kategori dihapus.'); }
      catch (e) { toast(errorText(e), 'error'); }
    },
  });
  delegate(root, 'click', '[data-new]', () => form(null));
  return on('catalog', () => table.setRows(allCategories()));
}
