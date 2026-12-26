// Halaman kasir.
import { html, render, $, delegate, raw, debounce } from '../lib/dom.js';
import { state, on } from '../core/state.js';
import { can } from '../core/permissions.js';
import { outbox } from '../core/sync.js';
import { watchCatalog, branchProducts, allCategories, sellables } from '../services/catalog.js';
import { watchStock, minOf } from '../services/stock.js';
import { watchCustomers } from '../services/customers.js';
import { checkout, holdCart } from '../services/sales.js';
import { currentShift, openShift } from '../services/shifts.js';
import { computeTotals } from '../lib/calc.js';
import { rupiah, num, initials, fmtDateTime, fmtTime } from '../lib/format.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { formModal } from '../ui/form.js';
import { toast } from '../ui/toast.js';
import { empty, errorText } from '../ui/states.js';
import { icon } from '../ui/icons.js';
import { printReceipt, receiptPreview, printerConfig } from '../printer/index.js';
import { newCart, loadCart, saveCart, addItem, setQty, setCustomer, lineDiscount, discountProblem, syncPrices } from './pos-cart.js';
import { openPayment } from './pos-payment.js';
import { pickCustomer, discountModal, customItemModal, scanModal, heldModal } from './pos-tools.js';

const PAGE = 60;

export default async function pos(root) {
  if (!state.branchId) return void render(root, empty('Belum ada cabang', 'Tambahkan cabang dulu di halaman Cabang.'));
  if (!can('pos', 'create')) return void render(root, empty('Tidak bisa bertransaksi', 'Role Anda tidak punya izin membuat penjualan.'));
  await watchCatalog();

  let shift = null, shiftError = null;
  try { shift = await currentShift(); } catch (e) { shiftError = e; }

  if (state.settings.requireShift && (!shift || shift.branchId !== state.branchId)) {
    return shiftGate(root, shift, shiftError);
  }

  const key = `pos.cart.${state.user.uid}.${state.branchId}`;
  let cart = loadCart(key);
  let stock = new Map(), customers = [];
  let q = '', cat = '', shown = PAGE, busy = false;

  render(root, html`<div class="pos">
    <section class="pos-products" aria-label="Daftar produk">
      <div class="pos-search">
        <label class="search">${icon('search', 18)}<input type="search" data-q placeholder="Cari atau pindai (F2)" aria-label="Cari produk" autocomplete="off" enterkeyhint="search"></label>
        <button type="button" class="btn-icon bordered" data-scan aria-label="Pindai barcode dengan kamera" title="Pindai barcode">${icon('scan')}</button>
        <button type="button" class="btn-icon bordered" data-custom aria-label="Tambah barang di luar katalog" title="Barang di luar katalog">${icon('plus')}</button>
      </div>
      <div class="chips" role="group" aria-label="Kategori" data-cats></div>
      <div data-grid></div>
    </section>
    <aside class="cart" aria-label="Keranjang" data-cart></aside>
    <button type="button" class="cart-bar" data-open-cart></button>
  </div>`);

  const wrap = $('.pos', root);
  const items = () => sellables(branchProducts()).filter(s => s.active);
  const byKey = () => new Map(items().map(s => [s.key, s]));
  const available = k => stock.get(k)?.qty || 0;
  const totals = () => computeTotals(cart, state.settings);

  function changed() {
    saveCart(key, cart);
    drawCart();
    drawGrid();
  }

  function drawCats() {
    const used = new Set(items().map(s => s.categoryId));
    const list = allCategories().filter(c => c.active !== false && used.has(c.id));
    render($('[data-cats]', root), list.length ? html`
      <button type="button" class="chip" data-cat="" aria-pressed="${String(cat === '')}">Semua</button>
      ${list.map(c => html`<button type="button" class="chip" data-cat="${c.id}" aria-pressed="${String(cat === c.id)}">${c.image && html`<img src="${c.image}" alt="">`}${c.name}</button>`)}` : html``);
  }

  function filtered() {
    const s = q.toLowerCase();
    return items().filter(i => (!cat || i.categoryId === cat) && (!s || `${i.name} ${i.sku || ''} ${i.barcode || ''}`.toLowerCase().includes(s)));
  }

  function drawGrid() {
    const list = filtered();
    const grid = $('[data-grid]', root);
    if (!items().length) {
      return void render(grid, empty('Belum ada produk di cabang ini', 'Tambahkan produk, atau pakai tombol tambah untuk barang di luar katalog.',
        can('products', 'create') ? html`<a class="btn btn-primary" href="#/products">Tambah produk</a>` : ''));
    }
    if (!list.length) return void render(grid, empty('Produk tidak ditemukan', 'Coba kata kunci lain.'));
    const images = list.some(i => i.image);
    render(grid, html`<div class="product-grid">${list.slice(0, shown).map(s => {
      const left = available(s.key);
      const out = s.trackStock && left <= 0;
      const low = s.trackStock && !out && left <= minOf(stock.get(s.key), s);
      const inCart = cart.items.find(i => i.key === s.key)?.qty;
      return html`<button type="button" class="tile" data-add="${s.key}" ${out && raw('disabled')}>
        ${images && html`<span class="tile-img">${s.image ? html`<img src="${s.image}" alt="" loading="lazy">` : html`<span class="tile-initial" aria-hidden="true">${initials(s.name)}</span>`}</span>`}
        <span class="tile-name">${s.name}</span>
        <span class="tile-price">${rupiah(s.price)}</span>
        <span class="tile-stock ${low && 'text-warn'} ${out && 'text-danger'}">${!s.trackStock ? 'Tersedia' : out ? 'Habis' : low ? `Sisa ${num(left)}` : `Stok ${num(left)}`}</span>
        ${inCart && html`<span class="tile-qty" aria-label="${num(inCart)} di keranjang">${num(inCart)}</span>`}
      </button>`;
    })}</div>
    ${list.length > shown && html`<button type="button" class="btn btn-block" data-more>Tampilkan ${Math.min(PAGE, list.length - shown)} produk lagi</button>`}`);
  }

  function drawCart() {
    const t = totals();
    const canDiscount = can('discounts', 'create');
    const s = state.settings;
    const box = $('[data-cart]', root);
    const scroll = $('.cart-lines', box)?.scrollTop || 0;
    render(box, html`
      <div class="cart-head">
        <h2>Keranjang</h2>
        <button type="button" class="btn btn-sm" data-hold ${!cart.items.length && raw('disabled')}>${icon('pause', 16)}Tahan</button>
        <button type="button" class="btn btn-sm" data-resume>${icon('play', 16)}Panggil</button>
        <button type="button" class="btn-icon" data-clear aria-label="Kosongkan keranjang" title="Kosongkan" ${!cart.items.length && raw('disabled')}>${icon('trash', 18)}</button>
        <button type="button" class="btn-icon cart-close" data-close-cart aria-label="Tutup keranjang">${icon('x')}</button>
      </div>
      <button type="button" class="cart-customer" data-customer>
        ${icon('user', 18)}<span>${cart.customer ? cart.customer.name : 'Pelanggan umum'}</span>
        <small>${cart.customer ? `${num(cart.customerPoints)} poin` : 'Pilih'}</small>
      </button>
      ${cart.items.length ? html`<ul class="cart-lines">${cart.items.map(i => html`<li>
        <div class="line-top"><span class="line-name">${i.name}</span><strong>${rupiah(i.price * i.qty - i.discount)}</strong></div>
        <div class="line-sub">${rupiah(i.price)}${i.discount > 0 && html`<span>, diskon ${rupiah(i.discount)}</span>`}</div>
        <div class="line-actions">
          <div class="stepper">
            <button type="button" data-dec="${i.key}" aria-label="Kurangi ${i.name}">${icon('minus', 16)}</button>
            <input type="number" inputmode="decimal" min="0" step="any" value="${i.qty}" data-qty="${i.key}" aria-label="Jumlah ${i.name}">
            <button type="button" data-inc="${i.key}" aria-label="Tambah ${i.name}">${icon('plus', 16)}</button>
          </div>
          ${canDiscount && html`<button type="button" class="btn-icon" data-line-discount="${i.key}" aria-label="Diskon ${i.name}" title="Diskon barang">${icon('tag', 18)}</button>`}
          <button type="button" class="btn-icon" data-remove="${i.key}" aria-label="Hapus ${i.name}" title="Hapus">${icon('trash', 18)}</button>
        </div>
      </li>`)}</ul>` : html`<div class="cart-lines cart-empty">${empty('Keranjang kosong', 'Ketuk produk atau pindai barcode.')}</div>`}
      <div class="cart-foot">
        <dl class="totals">
          <div><dt>Subtotal</dt><dd>${rupiah(t.subtotal)}</dd></div>
          ${t.discount > 0 && html`<div><dt>Diskon${t.memberDiscount > 0 ? ` (member ${num(cart.memberPercent)}%)` : ''}</dt><dd>-${rupiah(t.discount)}</dd></div>`}
          ${t.fee > 0 && html`<div><dt>Biaya tambahan</dt><dd>${rupiah(t.fee)}</dd></div>`}
          ${t.taxRate > 0 && html`<div><dt>${s.tax.name} ${num(t.taxRate)}%${t.taxInclusive ? ' (termasuk)' : ''}</dt><dd>${rupiah(t.tax)}</dd></div>`}
          <div class="grand"><dt>Total</dt><dd>${rupiah(t.total)}</dd></div>
        </dl>
        <div class="cart-tools">
          ${canDiscount && html`<button type="button" class="btn btn-sm" data-discount>Diskon</button>`}
          <button type="button" class="btn btn-sm" data-fee>Biaya</button>
          <button type="button" class="btn btn-sm" data-note>${cart.note ? 'Catatan (ada)' : 'Catatan'}</button>
          ${s.loyalty.enabled && cart.customer && cart.customerPoints > 0 && html`<button type="button" class="btn btn-sm" data-points>${cart.pointsUsed > 0 ? `${num(t.pointsUsed)} poin dipakai` : 'Pakai poin'}</button>`}
        </div>
        <button type="button" class="btn btn-primary btn-pay" data-pay ${!cart.items.length && raw('disabled')}>Bayar ${rupiah(t.total)} <kbd>F4</kbd></button>
      </div>`);
    const lines = $('.cart-lines', box);
    if (lines) lines.scrollTop = scroll;
    render($('[data-open-cart]', root), html`<span>${num(t.count)} barang</span><strong>${rupiah(t.total)}</strong><span>Lihat keranjang</span>`);
  }

  function add(item, qty = 1) {
    const error = addItem(cart, item, qty, available(item.key));
    if (error) return void toast(error, 'error');
    changed();
  }

  function byCode(code) {
    const c = code.trim().toLowerCase();
    const found = items().find(i => String(i.barcode || '').toLowerCase() === c || String(i.sku || '').toLowerCase() === c);
    if (found) { add(found); return true; }
    return false;
  }

  function update(mutate) {
    mutate();
    cart.items.forEach(i => { i.discount = lineDiscount(i); });
    changed();
  }

  const rules = () => ({ canGive: can('discounts', 'create'), canApprove: can('discounts', 'approve'), maxPercent: state.settings.discount.maxCashierPercent });

  function cartDiscount() {
    discountModal({
      title: 'Diskon transaksi', type: cart.discountType, value: cart.discountValue,
      onSave: (type, value) => {
        const next = { ...cart, discountType: type, discountValue: value };
        const error = discountProblem(computeTotals(next, state.settings), rules());
        if (error) return error;
        update(() => { cart.discountType = type; cart.discountValue = value; });
        return '';
      },
    });
  }

  function lineDiscountDialog(k) {
    const line = cart.items.find(i => i.key === k);
    discountModal({
      title: `Diskon: ${line.name}`, type: line.discountType, value: line.discountValue,
      onSave: (type, value) => {
        const next = { ...cart, items: cart.items.map(i => (i === line ? { ...i, discountType: type, discountValue: value } : i)) };
        next.items.forEach(i => { i.discount = lineDiscount(i); });
        const error = discountProblem(computeTotals(next, state.settings), rules());
        if (error) return error;
        update(() => { line.discountType = type; line.discountValue = value; });
        return '';
      },
    });
  }

  function hold() {
    if (!cart.items.length) return;
    formModal({
      title: 'Tahan transaksi', size: 'sm', submitText: 'Tahan',
      fields: [{ name: 'label', label: 'Nama atau nomor meja', wide: true, maxlength: 40 }],
      values: { label: cart.customer?.name || `Antrean ${fmtTime(Date.now())}` },
      onSubmit: async d => {
        await holdCart(cart, d.label || `Antrean ${fmtTime(Date.now())}`);
        cart = newCart();
        changed();
        toast('Transaksi ditahan.');
      },
    });
  }

  const resume = () => heldModal({
    hasItems: () => cart.items.length > 0,
    onResume: saved => {
      cart = { ...newCart(), ...saved };
      const moved = syncPrices(cart, byKey());
      if (moved.length) toast(`Harga diperbarui: ${moved.join(', ')}`, 'error');
      changed();
    },
  });

  function success(sale, queued) {
    openModal({
      title: queued ? 'Transaksi disimpan di perangkat' : 'Transaksi berhasil',
      size: 'sm',
      body: html`<p class="done-number">${sale.number}</p>
        <p class="pay-total"><span>${sale.status === 'pending' ? 'Belum dibayar' : 'Kembalian'}</span><strong>${rupiah(sale.status === 'pending' ? sale.total : sale.change)}</strong></p>
        ${queued && html`<p class="notice">Server belum mengonfirmasi. Transaksi akan dikirim otomatis saat online.</p>`}
        <details><summary>Pratinjau struk</summary>${receiptPreview(sale)}</details>`,
      footer: html`<button type="button" class="btn" data-print>${icon('printer', 18)}Cetak struk</button>
        <button type="button" class="btn btn-primary" data-close>Transaksi baru</button>`,
      onMount: el => {
        $('[data-print]', el).addEventListener('click', () => printReceipt(sale));
        $('.modal-foot [data-close]', el).focus();
      },
      onClose: () => $('[data-q]', root)?.focus(),
    });
    if (printerConfig().autoPrint) printReceipt(sale);
  }

  function pay() {
    if (busy || !cart.items.length) return;
    const moved = syncPrices(cart, byKey());
    if (moved.length) { changed(); toast(`Harga berubah: ${moved.join(', ')}. Periksa total.`, 'error'); return; }
    const t = totals();
    const problem = discountProblem(t, rules());
    if (problem) return void toast(problem, 'error');
    for (const line of cart.items) {
      if (line.trackStock && line.qty > available(line.key)) return void toast(`Stok ${line.name} tinggal ${num(available(line.key))}`, 'error');
    }
    openPayment({
      total: t.total,
      onSubmit: async (payments, pending) => {
        busy = true;
        try {
          const { sale, queued } = await checkout(cart, payments, { pending, shift: shift?.branchId === state.branchId ? shift : null, stock });
          cart = newCart();
          wrap.classList.remove('cart-open');
          changed();
          setTimeout(() => success(sale, queued), 0);
        } finally { busy = false; }
      },
    });
  }

  delegate(root, 'click', '[data-add]', (e, t) => { const item = byKey().get(t.dataset.add); if (item) add(item); });
  delegate(root, 'click', '[data-cat]', (e, t) => { cat = t.dataset.cat; shown = PAGE; drawCats(); drawGrid(); });
  delegate(root, 'click', '[data-more]', () => { shown += PAGE; drawGrid(); });
  delegate(root, 'click', '[data-scan]', () => scanModal(code => { if (!byCode(code)) toast(`Barcode ${code} tidak terdaftar.`, 'error'); }));
  delegate(root, 'click', '[data-custom]', () => customItemModal(add));
  delegate(root, 'click', '[data-inc]', (e, t) => {
    const line = cart.items.find(i => i.key === t.dataset.inc);
    const error = setQty(cart, line.key, line.qty + 1, available(line.key));
    if (error) toast(error, 'error'); else changed();
  });
  delegate(root, 'click', '[data-dec]', (e, t) => {
    const line = cart.items.find(i => i.key === t.dataset.dec);
    setQty(cart, line.key, line.qty - 1, available(line.key));
    changed();
  });
  delegate(root, 'change', '[data-qty]', (e, t) => {
    const error = setQty(cart, t.dataset.qty, Number(t.value), available(t.dataset.qty));
    if (error) toast(error, 'error');
    changed();
  });
  delegate(root, 'click', '[data-remove]', (e, t) => update(() => { cart.items = cart.items.filter(i => i.key !== t.dataset.remove); }));
  delegate(root, 'click', '[data-line-discount]', (e, t) => lineDiscountDialog(t.dataset.lineDiscount));
  delegate(root, 'click', '[data-discount]', cartDiscount);
  delegate(root, 'click', '[data-fee]', () => formModal({
    title: 'Biaya tambahan', size: 'sm', submitText: 'Terapkan',
    fields: [{ name: 'fee', label: 'Nominal (Rp), misalnya biaya layanan atau kemasan', type: 'money', min: 0, wide: true }],
    values: { fee: cart.fee || '' },
    onSubmit: async d => update(() => { cart.fee = Math.round(d.fee); }),
  }));
  delegate(root, 'click', '[data-note]', () => formModal({
    title: 'Catatan transaksi', size: 'sm',
    fields: [{ name: 'note', label: 'Catatan', type: 'textarea', wide: true, maxlength: 200 }],
    values: { note: cart.note },
    onSubmit: async d => update(() => { cart.note = d.note; }),
  }));
  delegate(root, 'click', '[data-points]', () => formModal({
    title: 'Pakai poin', size: 'sm', submitText: 'Terapkan',
    fields: [{ name: 'points', label: `Poin dipakai (punya ${num(cart.customerPoints)}, 1 poin = ${rupiah(state.settings.loyalty.pointValue)})`, type: 'number', min: 0, max: cart.customerPoints, wide: true }],
    values: { points: cart.pointsUsed || '' },
    onSubmit: async d => update(() => { cart.pointsUsed = Math.floor(d.points); }),
  }));
  delegate(root, 'click', '[data-customer]', () => pickCustomer(() => customers, c => update(() => setCustomer(cart, c, state.settings))));
  delegate(root, 'click', '[data-hold]', hold);
  delegate(root, 'click', '[data-resume]', resume);
  delegate(root, 'click', '[data-clear]', async () => {
    if (await confirmDialog({ title: 'Kosongkan keranjang?', message: 'Semua barang di keranjang akan dihapus.', danger: true, confirmText: 'Kosongkan' })) {
      cart = newCart();
      changed();
    }
  });
  delegate(root, 'click', '[data-pay]', pay);
  delegate(root, 'click', '[data-open-cart]', () => { wrap.classList.add('cart-open'); $('[data-close-cart]', root)?.focus(); });
  delegate(root, 'click', '[data-close-cart]', () => { wrap.classList.remove('cart-open'); $('[data-open-cart]', root)?.focus(); });

  const search = $('[data-q]', root);
  search.addEventListener('input', debounce(() => { q = search.value.trim(); shown = PAGE; drawGrid(); }, 160));
  search.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !search.value.trim()) return;
    e.preventDefault();
    q = search.value.trim();
    const hit = byCode(q) || (filtered().length === 1 && (add(filtered()[0]), true));
    if (hit) { search.value = ''; q = ''; }
    drawGrid();
  });

  // Pintasan keyboard, dan scanner barcode yang mengetik cepat lalu Enter.
  let buffer = '', last = 0;
  const onKey = e => {
    if (document.querySelector('dialog[open]')) return;
    const actions = { F2: () => search.focus(), F4: pay, F8: hold, F9: resume };
    if (actions[e.key]) { e.preventDefault(); actions[e.key](); return; }
    if (e.key === 'Escape') wrap.classList.remove('cart-open');
    if (e.target.closest('input, select, textarea, button, a')) return;
    if (e.timeStamp - last > 80) buffer = '';
    last = e.timeStamp;
    if (e.key === 'Enter' && buffer.length >= 4) { if (!byCode(buffer)) toast(`Barcode ${buffer} tidak terdaftar.`, 'error'); buffer = ''; }
    else if (e.key.length === 1) buffer += e.key;
  };
  document.addEventListener('keydown', onKey);

  drawCats(); drawGrid(); drawCart();
  const offs = [
    watchStock(state.branchId, map => { stock = map; drawGrid(); }, e => toast(errorText(e), 'error')),
    watchCustomers(list => {
      customers = list;
      const c = cart.customer && list.find(x => x.id === cart.customer.id);
      if (c && c.points !== cart.customerPoints) { cart.customerPoints = c.points || 0; changed(); }
    }, () => {}),
    on('catalog', () => { drawCats(); drawGrid(); }),
  ];

  return () => { offs.forEach(o => o()); document.removeEventListener('keydown', onKey); };
}

// Kasir wajib membuka shift sebelum menjual (bisa dimatikan di Pengaturan).
function shiftGate(root, shift, error) {
  const elsewhere = shift && shift.branchId !== state.branchId;
  const branchName = state.branches.find(b => b.id === shift?.branchId)?.name;
  const waiting = outbox().length;
  render(root, html`<div class="gate">
    <h2>${elsewhere ? 'Shift masih terbuka di cabang lain' : 'Shift belum dibuka'}</h2>
    ${error && html`<p class="text-danger">${errorText(error)}</p>`}
    ${elsewhere ? html`<p>Shift Anda di ${branchName || 'cabang lain'} sejak ${fmtDateTime(shift.openedAt)} belum ditutup. Pindah ke cabang itu, atau tutup dulu shiftnya.</p>
        <a class="btn" href="#/shifts">Buka halaman Shift kas</a>`
      : can('shifts', 'create') ? html`<p>Hitung uang di laci, lalu isi sebagai modal awal.</p>
        <form data-open>
          <label class="field"><span>Modal awal kas (Rp)</span><input type="number" inputmode="numeric" min="0" step="1" name="opening" required></label>
          <button type="submit" class="btn btn-primary">Buka shift</button>
        </form>
        ${waiting > 0 && html`<p>${waiting} transaksi masih menunggu sinkron.</p>`}`
      : html`<p>Role Anda tidak punya izin membuka shift. Minta atasan mengatur izinnya.</p>`}
  </div>`);
  $('[data-open]', root)?.addEventListener('submit', async e => {
    e.preventDefault();
    const input = e.target.elements.opening;
    if (input.value === '' || Number(input.value) < 0) return void toast('Isi modal awal, boleh 0.', 'error');
    const btn = $('button', e.target);
    btn.disabled = true;
    try {
      await openShift(Math.round(Number(input.value)));
      toast('Shift dibuka.');
      const { refresh } = await import('../core/router.js');
      refresh();
    } catch (err) { toast(errorText(err), 'error'); btn.disabled = false; }
  });
}
