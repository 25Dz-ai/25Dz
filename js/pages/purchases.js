// Pembelian: draf, disetujui (dipesan), diterima (stok bertambah), dibayar.
import { html, render, $, delegate, debounce } from '../lib/dom.js';
import { state, branch } from '../core/state.js';
import { can } from '../core/permissions.js';
import { watchCatalog, branchProducts, sellables, loadCosts, costAt } from '../services/catalog.js';
import {
  watchSuppliers, listPurchaseOrders, createPurchaseOrder, setOrderStatus, removeOrder, receiveOrder, payOrder, PO_STATUS, PAY_STATUS,
} from '../services/purchasing.js';
import { round3 } from '../services/stock.js';
import { rupiah, num, fmtDate, fmtDateTime } from '../lib/format.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { formModal } from '../ui/form.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { loading, errorText, errorState, empty } from '../ui/states.js';
import { exportButtons, bindExport } from '../ui/export.js';
import { printContent } from '../ui/print.js';
import { icon } from '../ui/icons.js';

const STATUS_CLASS = { draft: '', ordered: 'status-pending', received: 'status-paid', cancelled: 'status-cancelled' };
const PAY_CLASS = { unpaid: 'status-cancelled', partial: 'status-pending', paid: 'status-paid' };
const badge = (map, cls, v) => html`<span class="status ${cls[v]}">${map[v]}</span>`;

export default async function purchases(root) {
  await watchCatalog();
  const branchId = state.branchId;
  let suppliers = [], orders = [], table = null;

  render(root, html`<p class="muted">Cabang: ${branch()?.name}</p>
    <div class="page-head">
      ${can('purchases', 'create') && html`<button type="button" class="btn btn-primary" data-new>${icon('plus', 18)}Buat pembelian</button>`}
      ${can('purchases', 'export') && exportButtons()}
    </div><div data-host></div>`);
  const host = $('[data-host]', root);
  const offSuppliers = watchSuppliers(l => { suppliers = l; }, e => toast(errorText(e), 'error'));

  async function load() {
    render(host, loading());
    try { orders = await listPurchaseOrders(branchId); }
    catch (err) {
      render(host, errorState(err));
      $('[data-retry]', host).addEventListener('click', load);
      return;
    }
    if (!host.isConnected) return;
    const fresh = document.createElement('div');
    host.replaceChildren(fresh);
    table = dataTable(fresh, {
      rows: orders,
      searchKeys: ['number', 'supplierName'], searchPlaceholder: 'Cari nomor atau supplier',
      filters: [
        { key: 'status', label: 'Status', options: Object.entries(PO_STATUS) },
        { key: 'payStatus', label: 'Pembayaran', options: Object.entries(PAY_STATUS) },
      ],
      columns: [
        { key: 'number', label: 'Nomor', cls: 'mono' },
        { key: 'createdAt', label: 'Tanggal', render: o => fmtDate(o.createdAt) },
        { key: 'supplierName', label: 'Supplier' },
        { key: 'total', label: 'Total', align: 'right', render: o => rupiah(o.total) },
        { key: 'status', label: 'Status', render: o => badge(PO_STATUS, STATUS_CLASS, o.status) },
        { key: 'payStatus', label: 'Pembayaran', render: o => badge(PAY_STATUS, PAY_CLASS, o.payStatus) },
      ],
      emptyTitle: 'Belum ada pembelian', emptyText: 'Buat pembelian untuk mencatat barang yang dipesan ke supplier.',
      rowActions: () => actionBtn('view', 'eye', 'Lihat detail'),
      onAction: (act, po) => detail(po),
    });
  }

  function printOrder(po) {
    const b = branch();
    printContent(html`<div class="doc-print">
      <h1>Pesanan Pembelian ${po.number}</h1>
      <p><strong>${state.settings.name}</strong><br>${b?.address || state.settings.address}<br>${b?.phone || state.settings.phone} ${state.settings.email}</p>
      <p>Kepada: ${po.supplierName}<br>Tanggal: ${fmtDate(po.createdAt)}</p>
      <table><thead><tr><th>Barang</th><th class="num">Jumlah</th><th class="num">Harga</th><th class="num">Subtotal</th></tr></thead>
      <tbody>${po.items.map(i => html`<tr><td>${i.name}</td><td class="num">${num(i.qty)}</td><td class="num">${rupiah(i.cost)}</td><td class="num">${rupiah(i.qty * i.cost)}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td class="num">${rupiah(po.total)}</td></tr></tfoot></table>
      ${po.note && html`<p>Catatan: ${po.note}</p>`}
    </div>`);
  }

  function detail(po) {
    const left = po.total - (po.paidAmount || 0);
    const anyReceived = po.items.some(i => i.received > 0);
    const canManage = can('purchases', 'edit') || can('purchases', 'approve');
    openModal({
      title: po.number, size: 'lg',
      body: html`<dl class="info">
          <div><dt>Supplier</dt><dd>${po.supplierName}</dd></div>
          <div><dt>Dibuat</dt><dd>${fmtDateTime(po.createdAt)} oleh ${po.createdBy}</dd></div>
          <div><dt>Status</dt><dd>${badge(PO_STATUS, STATUS_CLASS, po.status)}</dd></div>
          <div><dt>Pembayaran</dt><dd>${badge(PAY_STATUS, PAY_CLASS, po.payStatus)} ${rupiah(po.paidAmount)} dari ${rupiah(po.total)}</dd></div>
          ${po.receivedBy && html`<div><dt>Terakhir diterima</dt><dd>${fmtDateTime(po.receivedAt)} oleh ${po.receivedBy}</dd></div>`}
          ${po.note && html`<div><dt>Catatan</dt><dd>${po.note}</dd></div>`}
        </dl>
        <div class="table-wrap"><table class="table">
          <thead><tr><th scope="col">Barang</th><th scope="col" class="num">Dipesan</th><th scope="col" class="num">Diterima</th><th scope="col" class="num">Harga beli</th><th scope="col" class="num">Subtotal</th></tr></thead>
          <tbody>${po.items.map(i => html`<tr><td data-label="Barang">${i.name}</td><td data-label="Dipesan" class="num">${num(i.qty)}</td><td data-label="Diterima" class="num">${num(i.received)}</td><td data-label="Harga beli" class="num">${rupiah(i.cost)}</td><td data-label="Subtotal" class="num">${rupiah(i.qty * i.cost)}</td></tr>`)}</tbody>
        </table></div>`,
      footer: html`
        ${can('purchases', 'print') && html`<button type="button" class="btn" data-print>${icon('printer', 18)}Cetak</button>`}
        ${po.status === 'draft' && can('purchases', 'delete') && html`<button type="button" class="btn btn-danger" data-delete>Hapus draf</button>`}
        ${['draft', 'ordered'].includes(po.status) && !anyReceived && canManage && html`<button type="button" class="btn btn-danger" data-cancel>Batalkan</button>`}
        ${po.status === 'draft' && can('purchases', 'approve') && html`<button type="button" class="btn btn-primary" data-approve>Setujui pesanan</button>`}
        ${po.status === 'ordered' && can('purchases', 'edit') && html`<button type="button" class="btn btn-primary" data-receive>Terima barang</button>`}
        ${po.status !== 'cancelled' && po.status !== 'draft' && left > 0 && canManage && html`<button type="button" class="btn" data-pay>Catat pembayaran</button>`}
        <button type="button" class="btn" data-close>Tutup</button>`,
      onMount: (el, close) => {
        const act = async (confirm, run, done) => {
          if (confirm && !(await confirmDialog(confirm))) return;
          try { await run(); toast(done); close(); load(); }
          catch (e) { toast(errorText(e), 'error'); }
        };
        $('[data-print]', el)?.addEventListener('click', () => { close(); printOrder(po); });
        $('[data-delete]', el)?.addEventListener('click', () => act({ title: 'Hapus draf?', message: `${po.number} dihapus permanen.`, danger: true, confirmText: 'Hapus' }, () => removeOrder(po), 'Draf dihapus.'));
        $('[data-cancel]', el)?.addEventListener('click', () => act({ title: 'Batalkan pesanan?', message: `${po.number} tidak bisa diterima lagi.`, danger: true, confirmText: 'Batalkan pesanan' }, () => setOrderStatus(po, 'cancelled'), 'Pesanan dibatalkan.'));
        $('[data-approve]', el)?.addEventListener('click', () => act({ title: 'Setujui pesanan?', message: `${po.number} senilai ${rupiah(po.total)} ditandai dipesan ke ${po.supplierName}.` }, () => setOrderStatus(po, 'ordered'), 'Pesanan disetujui.'));
        $('[data-receive]', el)?.addEventListener('click', () => { close(); receive(po); });
        $('[data-pay]', el)?.addEventListener('click', () => { close(); pay(po); });
      },
    });
  }

  function receive(po) {
    const rows = po.items.map((it, i) => ({ it, i, left: round3(it.qty - (it.received || 0)) })).filter(r => r.left > 0);
    formModal({
      title: `Terima barang ${po.number}`, submitText: 'Simpan penerimaan',
      fields: [{
        type: 'custom',
        render: () => html`<div class="lines-edit">${rows.map(r => html`<label class="line-edit">
          <span>${r.it.name}<small>Dipesan ${num(r.it.qty)}, belum diterima ${num(r.left)}</small></span>
          <input type="number" inputmode="decimal" min="0" max="${r.left}" step="any" value="${r.left}" data-recv="${r.i}" aria-label="Jumlah diterima ${r.it.name}"></label>`)}</div>`,
      }],
      onSubmit: async (d, form) => {
        const qtys = po.items.map((_, i) => Number(form.querySelector(`[data-recv="${i}"]`)?.value) || 0);
        const over = rows.find(r => qtys[r.i] > r.left);
        if (over) throw new Error(`${over.it.name}: paling banyak ${num(over.left)}.`);
        await receiveOrder(po, qtys);
        toast('Barang diterima, stok bertambah.');
        load();
      },
    });
  }

  function pay(po) {
    const left = po.total - (po.paidAmount || 0);
    formModal({
      title: `Bayar ${po.number}`, size: 'sm', submitText: 'Catat pembayaran',
      fields: [{ name: 'amount', label: `Nominal (sisa ${rupiah(left)})`, type: 'money', required: true, min: 1, max: left, wide: true }],
      values: { amount: left },
      onSubmit: async d => {
        if (!(await confirmDialog({ title: 'Catat pembayaran?', message: `${rupiah(d.amount)} untuk ${po.supplierName}.` }))) return { errors: {} };
        await payOrder(po, Math.round(d.amount));
        toast('Pembayaran dicatat.');
        load();
      },
    });
  }

  async function newOrder() {
    if (!suppliers.length) return toast('Tambahkan supplier dulu di halaman Supplier.', 'error');
    const items = sellables(branchProducts()).filter(s => s.trackStock && s.active);
    if (!items.length) return toast('Belum ada produk yang stoknya dilacak.', 'error');
    let costs;
    try { costs = await loadCosts(); }
    catch (e) { return toast(errorText(e), 'error'); }
    const lines = new Map();
    openModal({
      title: 'Pembelian baru', size: 'lg',
      body: html`<div class="form-grid">
          <p class="form-error" role="alert" hidden></p>
          <label class="field"><span>Supplier</span><select data-supplier>${suppliers.map(s => html`<option value="${s.id}">${s.name}</option>`)}</select></label>
          <label class="field"><span>Catatan</span><input data-note maxlength="200" autocomplete="off"></label>
          <label class="field field-wide"><span>Tambah barang</span><input type="search" data-q placeholder="Ketik nama, SKU, atau barcode" autocomplete="off"></label>
          <div class="field-wide" data-matches></div>
          <div class="field-wide" data-lines></div>
        </div>`,
      footer: html`<button type="button" class="btn" data-close>Batal</button>
        <button type="button" class="btn ${!can('purchases', 'approve') && 'btn-primary'}" data-save="draft">Simpan draf</button>
        ${can('purchases', 'approve') && html`<button type="button" class="btn btn-primary" data-save="ordered">Simpan dan setujui</button>`}`,
      onMount: (el, close) => {
        const q = $('[data-q]', el);
        const total = () => [...lines.values()].reduce((a, l) => a + Math.round((l.qty || 0) * (l.cost || 0)), 0);
        const drawTotal = () => { const t = $('[data-total]', el); if (t) t.textContent = rupiah(total()); };
        const drawLines = () => {
          render($('[data-lines]', el), lines.size ? html`<div class="lines-edit">${[...lines.values()].map(l => html`<div class="po-line">
              <span class="po-name">${l.name}</span>
              <label><small>Jumlah</small><input type="number" inputmode="decimal" min="0" step="any" value="${l.qty}" data-qty="${l.key}"></label>
              <label><small>Harga beli</small><input type="number" inputmode="numeric" min="0" step="1" value="${l.cost}" data-cost="${l.key}"></label>
              <button type="button" class="btn-icon" data-drop="${l.key}" aria-label="Hapus ${l.name}">${icon('trash', 18)}</button>
            </div>`)}</div><p class="pay-result"><span>Total</span><strong data-total>${rupiah(total())}</strong></p>`
            : empty('Belum ada barang', 'Cari barang lalu tekan untuk menambahkannya.'));
        };
        const drawMatches = () => {
          const v = q.value.trim().toLowerCase();
          const found = v ? items.filter(s => `${s.name} ${s.sku || ''} ${s.barcode || ''}`.toLowerCase().includes(v)).slice(0, 8) : [];
          render($('[data-matches]', el), !v ? '' : found.length
            ? html`<ul class="rows">${found.map(s => html`<li><button type="button" class="row-btn" data-add="${s.key}"><span>${s.name}</span><small>${s.sku || ''}</small></button></li>`)}</ul>`
            : empty('Barang tidak ditemukan'));
        };
        const addLine = key => {
          const s = items.find(x => x.key === key);
          const line = lines.get(key);
          if (line) line.qty = round3((line.qty || 0) + 1);
          else lines.set(key, { key, productId: s.productId, variantId: s.variantId, name: s.name, qty: 1, cost: costAt(costs.get(s.productId), s.key) });
          q.value = '';
          drawMatches();
          drawLines();
          q.focus();
        };
        q.addEventListener('input', debounce(drawMatches, 120));
        q.addEventListener('keydown', e => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const v = q.value.trim().toLowerCase();
          const exact = items.find(s => [s.barcode, s.sku].some(x => x && String(x).toLowerCase() === v));
          if (exact) addLine(exact.key);
          else drawMatches();
        });
        delegate(el, 'click', '[data-add]', (e, t) => addLine(t.dataset.add));
        delegate(el, 'click', '[data-drop]', (e, t) => { lines.delete(t.dataset.drop); drawLines(); });
        delegate(el, 'input', '[data-qty], [data-cost]', (e, t) => {
          const line = lines.get(t.dataset.qty || t.dataset.cost);
          line[t.dataset.qty ? 'qty' : 'cost'] = Number(t.value);
          drawTotal();
        });
        delegate(el, 'click', '[data-save]', async (e, t) => {
          const box = $('.form-error', el);
          const fail = msg => { box.textContent = msg; box.hidden = false; box.scrollIntoView({ block: 'nearest' }); };
          box.hidden = true;
          const list = [...lines.values()];
          if (!list.length) return fail('Tambahkan minimal satu barang.');
          if (list.some(l => !(l.qty > 0))) return fail('Jumlah setiap barang harus lebih dari 0.');
          if (list.some(l => !(l.cost >= 0))) return fail('Harga beli tidak boleh minus.');
          const supplier = suppliers.find(s => s.id === $('[data-supplier]', el).value);
          t.disabled = true;
          try {
            const number = await createPurchaseOrder(branchId, { supplier, items: list.map(l => ({ ...l, cost: Math.round(l.cost) })), note: $('[data-note]', el).value.trim(), status: t.dataset.save });
            toast(`${number} tersimpan.`);
            close();
            load();
          } catch (err) { fail(errorText(err)); t.disabled = false; }
        });
        drawLines();
        q.focus();
      },
    });
  }

  delegate(root, 'click', '[data-new]', newOrder);
  bindExport(root, () => ({
    title: 'Pembelian', subtitle: `${state.settings.name}, ${branch()?.name}`,
    columns: [...['Nomor', 'Tanggal', 'Supplier'].map(label => ({ label })), { label: 'Total', type: 'money' }, { label: 'Dibayar', type: 'money' }, { label: 'Status' }, { label: 'Pembayaran' }],
    rows: (table?.current() || []).map(o => [o.number, fmtDate(o.createdAt), o.supplierName, o.total, o.paidAmount || 0, PO_STATUS[o.status], PAY_STATUS[o.payStatus]]),
  }));
  await load();
  return offSuppliers;
}
