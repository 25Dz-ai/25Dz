// Manajemen produk: tambah, ubah, varian, impor, ekspor, barcode.
import { html, render, $, $$, delegate, raw, download } from '../lib/dom.js';
import { state, on } from '../core/state.js';
import { can, allBranches } from '../core/permissions.js';
import {
  watchCatalog, allProducts, branchProducts, allCategories, categoryName, saveProduct, setProductActive, removeProduct,
  findDuplicate, loadCosts, costAt, stockKey,
} from '../services/catalog.js';
import { watchStock, minOf } from '../services/stock.js';
import { planImport, runImport } from '../services/import.js';
import { IMPORT_HEADERS } from '../lib/product-import.js';
import { parseCsv, toCsv } from '../lib/csv.js';
import { toXlsx, readXlsx } from '../lib/xlsx.js';
import { barcodeSvg, generateEan13, isEan13, code128Modules } from '../lib/barcode.js';
import { rupiah, num, initials, dateKey } from '../lib/format.js';
import { newId } from '../lib/ids.js';
import { UNITS } from '../config/app.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { formModal } from '../ui/form.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { printContent } from '../ui/print.js';
import { errorText } from '../ui/states.js';
import { icon } from '../ui/icons.js';

const variantRow = (v = {}, withCost) => html`<div class="variant-row" data-vid="${v.id || newId(6)}">
  <input data-v="name" value="${v.name || ''}" placeholder="Nama varian" aria-label="Nama varian" maxlength="40">
  <input data-v="price" type="number" min="0" inputmode="numeric" value="${v.price ?? ''}" placeholder="Harga jual" aria-label="Harga jual varian">
  ${withCost && html`<input data-v="cost" type="number" min="0" inputmode="numeric" value="${v.cost || ''}" placeholder="Modal" aria-label="Harga modal varian">`}
  <input data-v="sku" value="${v.sku || ''}" placeholder="SKU" aria-label="SKU varian" maxlength="40">
  <input data-v="barcode" value="${v.barcode || ''}" placeholder="Barcode" aria-label="Barcode varian" maxlength="40">
  <button type="button" class="btn-icon" data-vremove aria-label="Hapus varian">${icon('trash', 18)}</button>
</div>`;

const margin = (price, cost) => (price > 0 && cost > 0 ? `${Math.round((price - cost) / price * 100)}%` : '-');

export default async function products(root) {
  await watchCatalog();
  let costs = await loadCosts(), stock = new Map(), table = null;
  const canCost = can('products', 'create') || can('products', 'edit') || can('reports', 'view');

  const data = () => (allBranches() ? allProducts() : branchProducts());
  const stockOf = p => (p.variants?.length ? p.variants.map(v => stockKey(p.id, v.id)) : [p.id])
    .reduce((a, k) => a + (stock.get(k)?.qty || 0), 0);
  const stockStatus = p => {
    if (p.trackStock === false) return 'none';
    const q = stockOf(p);
    return q <= 0 ? 'out' : q <= (p.variants?.length ? p.minStock || 0 : minOf(stock.get(p.id), p)) ? 'low' : 'ok';
  };
  const price = p => (p.variants?.length ? rupiah(Math.min(...p.variants.map(v => v.price))) + (p.variants.length > 1 ? ' ke atas' : '') : rupiah(p.price));
  const cost = p => costAt(costs.get(p.id), p.variants?.length ? stockKey(p.id, p.variants[0].id) : p.id);

  render(root, html`<div class="page-head">
      <div class="row-actions">
        ${can('products', 'create') && html`<button type="button" class="btn btn-primary" data-new>${icon('plus', 18)}Tambah produk</button>
        <button type="button" class="btn" data-import>${icon('upload', 18)}Impor</button>`}
      </div>
      ${can('products', 'export') && html`<div class="export"><button type="button" class="btn btn-sm" data-out="csv">${icon('download', 16)}CSV</button><button type="button" class="btn btn-sm" data-out="xlsx">${icon('download', 16)}Excel</button></div>`}
    </div>
    <div data-table></div>`);

  function draw() {
    const rows = data();
    if (table) return table.setRows(rows);
    table = dataTable($('[data-table]', root), {
      rows,
      searchKeys: ['name', 'sku', 'barcode', p => p.variants?.map(v => `${v.name} ${v.sku} ${v.barcode}`).join(' ')],
      searchPlaceholder: 'Cari nama, SKU, barcode',
      filters: [
        { key: 'categoryId', label: 'Kategori', options: allCategories().map(c => [c.id, c.name]) },
        { key: 'stock', label: 'Stok', options: [['ok', 'Aman'], ['low', 'Menipis'], ['out', 'Habis']], match: (p, v) => stockStatus(p) === v },
        { key: 'active', label: 'Status', options: [['true', 'Aktif'], ['false', 'Nonaktif']], match: (p, v) => String(p.active !== false) === v },
      ],
      columns: [
        { key: 'name', label: 'Produk', render: p => html`<div class="cell-product">${p.image ? html`<img src="${p.image}" alt="" loading="lazy">` : html`<span class="noimg" aria-hidden="true">${initials(p.name)}</span>`}<div><strong>${p.name}</strong><small>${p.sku || 'Tanpa SKU'}${p.variants?.length ? `, ${p.variants.length} varian` : ''}</small></div></div>` },
        { key: 'categoryId', label: 'Kategori', render: p => categoryName(p.categoryId), sortValue: p => categoryName(p.categoryId) },
        { key: 'price', label: 'Harga jual', align: 'right', render: price },
        ...(canCost ? [
          { key: 'cost', label: 'Modal', align: 'right', render: p => (cost(p) ? rupiah(cost(p)) : '-'), sortValue: cost },
          { key: 'margin', label: 'Margin', align: 'right', render: p => margin(p.variants?.length ? p.variants[0].price : p.price, cost(p)), noSort: true },
        ] : []),
        { key: 'stock', label: 'Stok', align: 'right', sortValue: stockOf, render: p => (p.trackStock === false ? 'Tidak dilacak' : html`<span class="${stockStatus(p) === 'low' && 'text-warn'} ${stockStatus(p) === 'out' && 'text-danger'}">${num(stockOf(p))} ${p.unit}</span>`) },
        { key: 'active', label: 'Status', render: p => html`<span class="status ${p.active !== false ? 'status-paid' : ''}">${p.active !== false ? 'Aktif' : 'Nonaktif'}</span>` },
      ],
      emptyTitle: 'Belum ada produk', emptyText: 'Tambahkan satu per satu, atau impor dari CSV/Excel.',
      rowActions: p => html`
        ${can('products', 'edit') && actionBtn('edit', 'edit', 'Ubah')}
        ${can('products', 'edit') && actionBtn('toggle', p.active !== false ? 'pause' : 'play', p.active !== false ? 'Nonaktifkan' : 'Aktifkan')}
        ${can('products', 'print') && actionBtn('barcode', 'scan', 'Barcode')}
        ${can('products', 'delete') && actionBtn('delete', 'trash', 'Hapus')}`,
      onAction: async (act, p) => {
        try {
          if (act === 'edit') form(p);
          if (act === 'barcode') labels(p);
          if (act === 'toggle') { await setProductActive(p, p.active === false); toast('Status produk diperbarui.'); }
          if (act === 'delete' && await confirmDialog({ title: `Hapus ${p.name}?`, message: 'Produk hilang dari kasir. Riwayat transaksinya tetap ada.', danger: true, confirmText: 'Hapus' })) {
            await removeProduct(p);
            toast('Produk dihapus.');
          }
        } catch (e) { toast(errorText(e), 'error'); }
      },
    });
  }

  function form(p) {
    const branchOptions = state.branches.map(b => [b.id, b.name]);
    const values = p
      ? { ...p, cost: p.variants?.length ? '' : cost(p) || '', trackStock: p.trackStock !== false, active: p.active !== false }
      : { unit: 'pcs', trackStock: true, active: true, minStock: 0, branchIds: [] };
    const variantsHtml = () => html`<h3 class="form-heading">Varian (opsional)</h3>
      <div data-variants>${(p?.variants || []).map(v => variantRow({ ...v, cost: costAt(costs.get(p.id), stockKey(p.id, v.id)) }, true))}</div>
      <button type="button" class="btn btn-sm" data-vadd>${icon('plus', 16)}Tambah varian</button>
      <small>Kalau ada varian, harga diambil dari tiap varian.</small>`;
    formModal({
      title: p ? `Ubah ${p.name}` : 'Produk baru', size: 'lg',
      fields: [
        { name: 'name', label: 'Nama produk', required: true, wide: true, maxlength: 80 },
        { name: 'categoryId', label: 'Kategori', type: 'select', options: [['', 'Tanpa kategori'], ...allCategories().map(c => [c.id, c.name])] },
        { name: 'unit', label: 'Satuan', type: 'select', options: [...new Set([...UNITS, values.unit])].map(u => [u, u]) },
        { name: 'sku', label: 'SKU' },
        { name: 'barcode', label: 'Barcode' },
        { type: 'custom', render: () => html`<button type="button" class="btn btn-sm" data-gen>Buat barcode otomatis</button>` },
        { name: 'price', label: 'Harga jual (Rp)', type: 'money' },
        { name: 'cost', label: 'Harga modal (Rp)', type: 'money' },
        { name: 'trackStock', label: 'Lacak stok barang ini', type: 'checkbox' },
        ...(p ? [] : [{ name: 'initialStock', label: 'Stok awal di cabang aktif', type: 'number' }]),
        { name: 'minStock', label: 'Stok minimum', type: 'number' },
        { name: 'description', label: 'Deskripsi', type: 'textarea', wide: true },
        { name: 'image', label: 'Gambar produk', type: 'image', wide: true, imageMax: 280, imageChars: 26000 },
        ...(branchOptions.length > 1 ? [{ name: 'branchIds', label: 'Dijual di cabang (kosong berarti semua)', type: 'checks', options: branchOptions, wide: true }] : []),
        { type: 'custom', render: variantsHtml },
        { name: 'active', label: 'Aktif dijual', type: 'checkbox' },
      ],
      values,
      onMount: f => {
        delegate(f, 'click', '[data-vadd]', () => $('[data-variants]', f).insertAdjacentHTML('beforeend', String(variantRow({}, true))));
        delegate(f, 'click', '[data-vremove]', (e, t) => t.closest('.variant-row').remove());
        delegate(f, 'click', '[data-gen]', () => { f.elements.barcode.value = generateEan13(); });
      },
      onSubmit: async (d, f) => {
        const variants = $$('.variant-row', f).map(row => {
          const get = k => $(`[data-v="${k}"]`, row)?.value.trim() || '';
          return { id: row.dataset.vid, name: get('name'), price: Math.round(Number(get('price'))), cost: Math.round(Number(get('cost')) || 0), sku: get('sku'), barcode: get('barcode'), rawPrice: get('price') };
        });
        if (variants.some(v => !v.name || v.rawPrice === '' || v.price < 0)) throw new Error('Setiap varian butuh nama dan harga jual.');
        if (!variants.length && !(d.price > 0)) return { errors: { price: 'Isi harga jual' } };
        const errors = {};
        for (const field of ['sku', 'barcode']) if (findDuplicate(field, d[field], p?.id)) errors[field] = `${field === 'sku' ? 'SKU' : 'Barcode'} sudah dipakai produk lain`;
        if (d.barcode && !isEan13(d.barcode)) { try { code128Modules(d.barcode); } catch (e) { errors.barcode = e.message; } }
        if (Object.keys(errors).length) return { errors };
        for (const v of variants) {
          if (findDuplicate('sku', v.sku, p?.id) || findDuplicate('barcode', v.barcode, p?.id)) throw new Error(`SKU atau barcode varian ${v.name} sudah dipakai.`);
        }

        const id = p?.id || newId();
        const { cost: c, initialStock = 0, ...rest } = d;
        const product = {
          ...rest, price: variants.length ? Math.min(...variants.map(v => v.price)) : Math.round(d.price),
          variants: variants.map(({ cost: _c, rawPrice, ...v }) => v), branchIds: d.branchIds || p?.branchIds || [],
        };
        const costMap = variants.length
          ? Object.fromEntries(variants.filter(v => v.cost > 0).map(v => [stockKey(id, v.id), v.cost]))
          : c > 0 || costAt(costs.get(id), id) ? { [id]: Math.round(c || 0) } : {};
        const initial = variants.length ? {} : { [id]: initialStock };
        await saveProduct(product, { existing: p, id, costs: costMap, initialStock: initial, history: costs.get(id) || [] });
        costs = await loadCosts();
        toast(p ? 'Produk diperbarui.' : variants.length && d.trackStock ? 'Produk ditambahkan. Isi stok varian di halaman Stok.' : 'Produk ditambahkan.');
        draw();
      },
    });
  }

  function labels(p) {
    const list = (p.variants?.length ? p.variants.map(v => ({ name: `${p.name} (${v.name})`, price: v.price, code: v.barcode || v.sku })) : [{ name: p.name, price: p.price, code: p.barcode || p.sku }]).filter(x => x.code);
    if (!list.length) return toast('Isi barcode produk ini dulu (tombol Ubah).', 'error');
    const label = x => html`<div class="label"><strong>${x.name}</strong>${raw(barcodeSvg(x.code))}<span>${x.code}</span><span>${rupiah(x.price)}</span></div>`;
    openModal({
      title: 'Cetak label barcode', size: 'sm',
      body: html`<div class="labels">${list.map(label)}</div><label class="field"><span>Jumlah lembar per barang</span><input type="number" min="1" max="100" value="1" data-count></label>`,
      footer: html`<button type="button" class="btn" data-close>Tutup</button><button type="button" class="btn btn-primary" data-print>Cetak label</button>`,
      onMount: (el, close) => $('[data-print]', el).addEventListener('click', () => {
        const count = Math.max(1, Math.min(100, Number($('[data-count]', el).value) || 1));
        close();
        printContent(html`<div class="labels labels-print">${list.flatMap(x => Array.from({ length: count }, () => label(x)))}</div>`, { margin: '8mm' });
      }),
    });
  }

  function importDialog() {
    let plan = null;
    openModal({
      title: 'Impor produk',
      body: html`<p>Pilih file .csv atau .xlsx. Kolom wajib: <b>nama</b> dan <b>harga_jual</b>. Kolom stok kosong berarti stok tidak dilacak.</p>
        <button type="button" class="btn btn-sm" data-template>${icon('download', 16)}Unduh contoh format</button>
        <label class="field"><span>File produk</span><input type="file" accept=".csv,.xlsx" data-file></label>
        <div data-preview aria-live="polite"></div>`,
      footer: html`<button type="button" class="btn" data-close>Batal</button><button type="button" class="btn btn-primary" data-run disabled>Impor</button>`,
      onMount: (el, close) => {
        const preview = $('[data-preview]', el);
        const run = $('[data-run]', el);
        $('[data-template]', el).addEventListener('click', () => download('contoh-impor-produk.csv', toCsv(IMPORT_HEADERS, [['Kopi Susu', 'KS-01', '', 'Minuman', '18000', '7000', '20', '5', 'cup', '', 'aktif']])));
        $('[data-file]', el).addEventListener('change', async e => {
          const file = e.target.files[0];
          run.disabled = true;
          if (!file) return;
          try {
            const tbl = /\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseCsv(await file.text());
            plan = planImport(tbl);
            render(preview, html`<p><strong>${plan.rows.length}</strong> baris siap diimpor, <strong>${plan.errors.length}</strong> dilewati.</p>
              ${plan.errors.length > 0 && html`<ul class="rows">${plan.errors.slice(0, 8).map(x => html`<li><div><strong>Baris ${x.row}: ${x.name || '(tanpa nama)'}</strong><small>${x.problems}</small></div></li>`)}</ul>`}`);
            run.disabled = !plan.rows.length;
          } catch (err) { render(preview, html`<p class="text-danger">${err.message}</p>`); }
        });
        run.addEventListener('click', async () => {
          run.disabled = true;
          try {
            await runImport(plan.rows, (done, total) => { run.textContent = `${done}/${total}`; });
            costs = await loadCosts();
            toast(`${plan.rows.length} produk diimpor.`);
            close();
            draw();
          } catch (err) { render(preview, html`<p class="text-danger">${errorText(err)}</p>`); run.textContent = 'Impor'; run.disabled = false; }
        });
      },
    });
  }

  function exportList(format) {
    const rows = (table?.current() || []).flatMap(p => (p.variants?.length
      ? p.variants.map(v => ({ ...p, name: `${p.name} (${v.name})`, sku: v.sku, barcode: v.barcode, price: v.price, key: stockKey(p.id, v.id) }))
      : [{ ...p, key: p.id }]))
      .map(p => [p.name, p.sku || '', p.barcode || '', categoryName(p.categoryId), p.price, canCost ? costAt(costs.get(p.id), p.key) : '',
        p.trackStock === false ? '' : stock.get(p.key)?.qty || 0, p.minStock || 0, p.unit, p.description || '', p.active !== false ? 'aktif' : 'nonaktif']);
    if (!rows.length) return toast('Tidak ada data untuk diekspor.', 'error');
    download(`produk-${dateKey()}.${format}`, format === 'csv' ? toCsv(IMPORT_HEADERS, rows) : toXlsx(IMPORT_HEADERS, rows, 'Produk'));
  }

  delegate(root, 'click', '[data-new]', () => form(null));
  delegate(root, 'click', '[data-import]', importDialog);
  delegate(root, 'click', '[data-out]', (e, t) => exportList(t.dataset.out));

  draw();
  const offs = [
    on('catalog', draw),
    watchStock(state.branchId, map => { stock = map; draw(); }, e => toast(errorText(e), 'error')),
  ];
  return () => offs.forEach(o => o());
}
