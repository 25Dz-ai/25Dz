// Stok: daftar, masuk/keluar/penyesuaian, opname, transfer antar cabang, riwayat.
import { html, render, $, $$, delegate, debounce } from '../lib/dom.js';
import { state, on, branch } from '../core/state.js';
import { can, myBranches } from '../core/permissions.js';
import { watchCatalog, branchProducts, sellables } from '../services/catalog.js';
import { watchStock, minOf, changeStock, transferStock, setMinStock, fetchMovements } from '../services/stock.js';
import { MOVEMENT_TYPES } from '../config/app.js';
import { num, fmtDateTime } from '../lib/format.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { rangeFilter } from '../ui/range.js';
import { formModal } from '../ui/form.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { empty, loading, errorText, errorState } from '../ui/states.js';
import { exportButtons, bindExport } from '../ui/export.js';
import { icon } from '../ui/icons.js';

export default async function inventory(root) {
  await watchCatalog();
  let stock = new Map(), tab = 'levels', cleanupTab = () => {}, table = null, report = null;
  const items = () => sellables(branchProducts()).filter(s => s.trackStock);
  const qty = k => stock.get(k)?.qty || 0;
  const min = s => minOf(stock.get(s.key), s);
  const status = s => (qty(s.key) <= 0 ? 'out' : qty(s.key) <= min(s) ? 'low' : 'ok');
  const others = myBranches().filter(b => b.id !== state.branchId && b.active !== false);

  const tabs = [
    ['levels', 'Stok'],
    ...(can('inventory', 'create') ? [['opname', 'Stock opname']] : []),
    ...(can('inventory', 'create') && others.length ? [['transfer', 'Transfer cabang']] : []),
    ['history', 'Riwayat'],
  ];

  render(root, html`<p class="muted">Cabang: ${branch()?.name}</p>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button type="button" role="tab" data-tab="${k}" aria-selected="${String(k === tab)}">${l}</button>`)}</div>
    <div data-pane role="tabpanel"></div>`);
  const pane = $('[data-pane]', root);

  function move(item, type) {
    const adjust = type === 'adjust';
    formModal({
      title: `${MOVEMENT_TYPES[type]}: ${item.name}`, size: 'sm',
      fields: [
        { name: 'qty', label: adjust ? `Stok seharusnya (sekarang ${num(qty(item.key))})` : 'Jumlah', type: 'number', required: true, min: adjust ? 0 : 0.001, wide: true, emptyValue: '' },
        { name: 'reason', label: 'Alasan', required: true, wide: true, maxlength: 140 },
      ],
      onSubmit: async d => {
        if (type === 'out' && !(await confirmDialog({ title: 'Keluarkan stok?', message: `${num(d.qty)} ${item.name} akan dikurangi dari stok.`, danger: true }))) return { errors: {} };
        const line = adjust ? { item, set: d.qty } : { item, delta: type === 'in' ? d.qty : -d.qty };
        await changeStock({ branchId: state.branchId, type, reason: d.reason, lines: [line] });
        toast('Stok diperbarui.');
      },
    });
  }

  function minimum(item) {
    formModal({
      title: `Stok minimum: ${item.name}`, size: 'sm',
      fields: [{ name: 'min', label: 'Beri peringatan saat stok tinggal', type: 'number', required: true, wide: true }],
      values: { min: min(item) },
      onSubmit: async d => { await setMinStock(state.branchId, item, d.min); toast('Stok minimum disimpan.'); },
    });
  }

  const levelRows = () => items().map(s => ({ ...s, qty: qty(s.key), min: min(s), status: status(s) }));

  function levels() {
    render(pane, html`<div class="page-head"><p class="muted" data-alert></p>${can('inventory', 'export') && exportButtons()}</div><div data-t></div>`);
    table = dataTable($('[data-t]', pane), {
      rows: levelRows(), searchKeys: ['name', 'sku', 'barcode'], searchPlaceholder: 'Cari barang',
      filters: [{ key: 'status', label: 'Status', options: [['ok', 'Aman'], ['low', 'Menipis'], ['out', 'Habis']] }],
      columns: [
        { key: 'name', label: 'Barang' },
        { key: 'sku', label: 'SKU', render: s => s.sku || '-' },
        { key: 'qty', label: 'Stok', align: 'right', render: s => `${num(s.qty)} ${s.unit}` },
        { key: 'min', label: 'Minimum', align: 'right', render: s => num(s.min) },
        { key: 'status', label: 'Status', render: s => html`<span class="status status-${{ ok: 'paid', low: 'pending', out: 'cancelled' }[s.status]}">${{ ok: 'Aman', low: 'Menipis', out: 'Habis' }[s.status]}</span>` },
      ],
      emptyTitle: 'Belum ada barang yang dilacak stoknya',
      rowActions: (can('inventory', 'create') || can('inventory', 'edit')) ? () => html`
        ${can('inventory', 'create') && html`<button type="button" class="btn btn-sm" data-act="in">Masuk</button>
        <button type="button" class="btn btn-sm" data-act="out">Keluar</button>`}
        ${can('inventory', 'edit') && html`${actionBtn('adjust', 'edit', 'Sesuaikan stok')}${actionBtn('min', 'bell', 'Atur stok minimum')}`}` : null,
      onAction: (act, row) => (act === 'min' ? minimum(row) : move(row, act)),
    });
    alertLine();
  }

  function alertLine() {
    const el = $('[data-alert]', pane);
    if (!el) return;
    const low = items().filter(s => status(s) !== 'ok').length;
    el.textContent = low ? `${low} barang menipis atau habis.` : 'Semua stok di atas batas minimum.';
  }

  function opname() {
    const list = items();
    if (!list.length) return void render(pane, empty('Belum ada barang yang dilacak stoknya'));
    const counts = new Map();
    render(pane, html`<p>Isi jumlah fisik hasil hitung. Baris yang dikosongkan tidak diubah.</p>
      <label class="search">${icon('search', 18)}<input type="search" data-q placeholder="Cari barang" aria-label="Cari barang"></label>
      <div data-lines></div>
      <label class="field"><span>Keterangan opname</span><input data-reason maxlength="140" value="Stock opname"></label>
      <button type="button" class="btn btn-primary" data-save>Simpan hasil opname</button>`);
    const draw = () => {
      const q = $('[data-q]', pane).value.trim().toLowerCase();
      render($('[data-lines]', pane), html`<div class="lines-edit">${list.filter(s => !q || `${s.name} ${s.sku || ''} ${s.barcode || ''}`.toLowerCase().includes(q)).map(s => html`<label class="line-edit">
        <span>${s.name}<small>Tercatat ${num(qty(s.key))} ${s.unit}</small></span>
        <input type="number" inputmode="decimal" min="0" step="any" data-count="${s.key}" value="${counts.get(s.key) ?? ''}" aria-label="Jumlah fisik ${s.name}"></label>`)}</div>`);
    };
    $('[data-q]', pane).addEventListener('input', debounce(draw));
    $('[data-lines]', pane).addEventListener('input', e => {
      const k = e.target.dataset.count;
      if (e.target.value === '') counts.delete(k); else counts.set(k, Number(e.target.value));
    });
    $('[data-save]', pane).addEventListener('click', async e => {
      const lines = list.filter(s => counts.has(s.key)).map(s => ({ item: s, set: counts.get(s.key) }));
      if (!lines.length) return toast('Belum ada jumlah fisik yang diisi.', 'error');
      if (lines.some(l => !(l.set >= 0))) return toast('Jumlah tidak boleh minus.', 'error');
      const changed = lines.filter(l => l.set !== qty(l.item.key)).length;
      if (!(await confirmDialog({ title: 'Simpan hasil opname?', message: `${lines.length} barang dihitung, ${changed} berbeda dari catatan.` }))) return;
      const btn = e.target;
      btn.disabled = true;
      try {
        for (let i = 0; i < lines.length; i += 100) {
          await changeStock({ branchId: state.branchId, type: 'opname', reason: $('[data-reason]', pane).value.trim() || 'Stock opname', lines: lines.slice(i, i + 100) });
        }
        counts.clear();
        draw();
        toast('Hasil opname disimpan.');
      } catch (err) { toast(errorText(err), 'error'); }
      btn.disabled = false;
    });
    draw();
  }

  function transfer() {
    const list = items();
    render(pane, html`<div class="form-grid">
      <label class="field"><span>Cabang tujuan</span><select data-to>${others.map(b => html`<option value="${b.id}">${b.name}</option>`)}</select></label>
      <label class="field"><span>Keterangan</span><input data-reason maxlength="140" value="Transfer stok"></label>
      <label class="field"><span>Barang</span><select data-item>${list.map(s => html`<option value="${s.key}">${s.name} (stok ${num(qty(s.key))})</option>`)}</select></label>
      <label class="field"><span>Jumlah</span><input type="number" inputmode="decimal" min="0" step="any" data-n></label>
    </div>
    <button type="button" class="btn" data-addline>Tambahkan ke daftar</button>
    <div data-picked></div>
    <button type="button" class="btn btn-primary" data-send disabled>Kirim transfer</button>`);
    const picked = new Map();
    const draw = () => {
      render($('[data-picked]', pane), picked.size
        ? html`<ul class="rows">${[...picked].map(([k, l]) => html`<li><div><strong>${l.item.name}</strong><small>${num(l.qty)} ${l.item.unit}</small></div><button type="button" class="btn-icon" data-drop="${k}" aria-label="Hapus ${l.item.name}">${icon('trash', 18)}</button></li>`)}</ul>`
        : empty('Daftar transfer masih kosong'));
      $('[data-send]', pane).disabled = !picked.size;
    };
    $('[data-addline]', pane).addEventListener('click', () => {
      const item = list.find(s => s.key === $('[data-item]', pane).value);
      const n = Number($('[data-n]', pane).value);
      if (!item || !(n > 0)) return toast('Pilih barang dan isi jumlahnya.', 'error');
      if (n > qty(item.key)) return toast(`Stok ${item.name} tinggal ${num(qty(item.key))}.`, 'error');
      picked.set(item.key, { item, qty: n });
      $('[data-n]', pane).value = '';
      draw();
    });
    $('[data-picked]', pane).addEventListener('click', e => {
      const t = e.target.closest('[data-drop]');
      if (t) { picked.delete(t.dataset.drop); draw(); }
    });
    $('[data-send]', pane).addEventListener('click', async e => {
      const to = others.find(b => b.id === $('[data-to]', pane).value);
      if (!(await confirmDialog({ title: `Kirim ke ${to.name}?`, message: `${picked.size} barang dipindahkan dari ${branch().name}.` }))) return;
      const btn = e.target;
      btn.disabled = true;
      try {
        await transferStock({ from: state.branchId, to: to.id, fromName: branch().name, toName: to.name, reason: $('[data-reason]', pane).value.trim() || 'Transfer stok', lines: [...picked.values()] });
        picked.clear();
        draw();
        toast('Transfer selesai.');
      } catch (err) { toast(errorText(err), 'error'); btn.disabled = false; }
    });
    draw();
  }

  function history() {
    render(pane, html`<div class="page-head"><div data-range></div>${can('inventory', 'export') && exportButtons()}</div><div data-h></div>`);
    let token = 0;
    const getRange = rangeFilter($('[data-range]', pane), { initial: '7d', onChange: () => load() });
    const host = $('[data-h]', pane);
    async function load() {
      const mine = ++token;
      render(host, loading());
      const r = getRange();
      try {
        const moves = await fetchMovements(state.branchId, r.from, r.to);
        if (mine !== token || !host.isConnected) return;
        const rows = moves.flatMap(m => m.lines.map(l => ({ ...l, at: m.at, type: m.type, reason: m.reason, ref: m.ref, userName: m.userName })));
        report = {
          title: 'Riwayat stok', subtitle: `${branch().name}, ${r.label}`,
          columns: ['Waktu', 'Barang', 'Jenis', 'Sebelum', 'Perubahan', 'Sesudah', 'Alasan', 'Referensi', 'Oleh'].map(label => ({ label })),
          rows: rows.map(x => [fmtDateTime(x.at), x.name, MOVEMENT_TYPES[x.type], x.before, x.delta, x.after, x.reason, x.ref || '', x.userName]),
        };
        const fresh = document.createElement('div');
        host.replaceChildren(fresh);
        dataTable(fresh, {
          rows, searchKeys: ['name', 'reason', 'ref', 'userName'], searchPlaceholder: 'Cari barang, alasan, atau pengguna',
          filters: [{ key: 'type', label: 'Jenis', options: Object.entries(MOVEMENT_TYPES) }],
          columns: [
            { key: 'at', label: 'Waktu', render: x => fmtDateTime(x.at) },
            { key: 'name', label: 'Barang' },
            { key: 'type', label: 'Jenis', render: x => MOVEMENT_TYPES[x.type] },
            { key: 'before', label: 'Sebelum', align: 'right', render: x => num(x.before) },
            { key: 'delta', label: 'Perubahan', align: 'right', render: x => html`<span class="${x.delta < 0 ? 'text-danger' : 'text-ok'}">${x.delta > 0 ? '+' : ''}${num(x.delta)}</span>` },
            { key: 'after', label: 'Sesudah', align: 'right', render: x => num(x.after) },
            { key: 'reason', label: 'Alasan' },
            { key: 'userName', label: 'Oleh' },
          ],
          emptyTitle: 'Belum ada perubahan stok di periode ini',
        });
      } catch (err) {
        render(host, errorState(err));
        $('[data-retry]', host).addEventListener('click', load);
      }
    }
    load();
  }

  const views = { levels, opname, transfer, history };
  function show(name) {
    tab = name;
    table = null;
    report = null;
    $$('[data-tab]', root).forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    views[name]();
  }

  delegate(root, 'click', '[data-tab]', (e, t) => show(t.dataset.tab));
  bindExport(root, () => (tab === 'levels' ? {
    title: 'Stok', subtitle: branch().name,
    columns: [{ label: 'Barang', weight: 2 }, { label: 'SKU' }, { label: 'Stok', type: 'number' }, { label: 'Minimum', type: 'number' }, { label: 'Satuan' }],
    rows: (table?.current() || []).map(s => [s.name, s.sku || '', s.qty, s.min, s.unit]),
  } : report));
  show('levels');

  const refreshLevels = () => { if (tab === 'levels' && table) { table.setRows(levelRows()); alertLine(); } };
  const offs = [watchStock(state.branchId, map => { stock = map; refreshLevels(); }, e => toast(errorText(e), 'error')), on('catalog', refreshLevels)];
  return () => { offs.forEach(o => o()); cleanupTab(); };
}
