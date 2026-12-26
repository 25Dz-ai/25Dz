import test from 'node:test';
import assert from 'node:assert/strict';
import { rupiah, num, dateKey, dayStart, range, setTimezone, fmtDateTime } from '../js/lib/format.js';
import { newCart, addItem, setQty, lineDiscount, setCustomer, discountProblem, syncPrices } from '../js/pages/pos-cart.js';
import { txNumber } from '../js/lib/ids.js';

test('format Rupiah dan angka Indonesia', () => {
  assert.equal(rupiah(10000), 'Rp10.000');
  assert.equal(rupiah(-2500), '-Rp2.500');
  assert.equal(rupiah(undefined), 'Rp0');
  assert.equal(num(1.5), '1,5');
});

test('tanggal mengikuti zona waktu toko', () => {
  const lateNight = Date.parse('2026-12-24T23:30:00+07:00');
  setTimezone('Asia/Jakarta');
  assert.equal(dateKey(lateNight), '2026-12-24');
  assert.equal(fmtDateTime(lateNight), '24/12/2026 23:30');
  setTimezone('Asia/Jayapura');
  assert.equal(dateKey(lateNight), '2026-12-25');
  setTimezone('Asia/Jakarta');
  assert.equal(dayStart('2026-12-24'), Date.parse('2026-12-24T00:00:00+07:00'));
});

test('rentang periode dan periode pembanding', () => {
  const now = Date.parse('2026-12-24T10:00:00+07:00');
  const today = range('today', null, null, now);
  assert.equal(today.from, dayStart('2026-12-24'));
  assert.equal(today.prevTo, today.from - 1);
  assert.equal(range('7d', null, null, now).from, dayStart('2026-12-18'));
  assert.equal(range('month', null, null, now).from, dayStart('2026-12-01'));
  const swapped = range('custom', '2026-12-10', '2026-12-01', now);
  assert.ok(swapped.from < swapped.to);
});

test('nomor transaksi: nomor urut dan kode perangkat saat offline', () => {
  assert.equal(txNumber('TRX-{TGL}-{URUT}', { date: '2026-12-24', seq: 7 }), 'TRX-20261224-0007');
  assert.equal(txNumber('{CABANG}-{TGL}', { date: '2026-12-24', seq: 7, branchCode: 'PST', device: 'K7Q' }), 'PST-20261224-K7Q007');
});

const kopi = { key: 'p1', productId: 'p1', name: 'Kopi', price: 18000, trackStock: true };

test('keranjang: stok divalidasi, jumlah nol menghapus baris', () => {
  const cart = newCart();
  assert.equal(addItem(cart, kopi, 2, 5), '');
  assert.equal(addItem(cart, kopi, 4, 5), 'Stok Kopi tinggal 5');
  assert.equal(cart.items[0].qty, 2);
  setQty(cart, 'p1', 0, 5);
  assert.equal(cart.items.length, 0);
});

test('keranjang: diskon persen dan nominal dibatasi harga baris', () => {
  assert.equal(lineDiscount({ price: 18000, qty: 2, discountType: 'percent', discountValue: 10 }), 3600);
  assert.equal(lineDiscount({ price: 18000, qty: 1, discountType: 'amount', discountValue: 99999 }), 18000);
});

test('keranjang: diskon member mengikuti tingkat pelanggan', () => {
  const cart = newCart();
  setCustomer(cart, { id: 'c1', name: 'Sari', member: 'gold', points: 12 }, { member: { gold: 5 } });
  assert.equal(cart.memberPercent, 5);
  assert.equal(cart.customerPoints, 12);
  setCustomer(cart, null, {});
  assert.equal(cart.memberPercent, 0);
});

test('batas diskon kasir', () => {
  const totals = { itemDiscount: 0, cartDiscount: 3000, subtotal: 20000 };
  assert.match(discountProblem(totals, { canGive: true, canApprove: false, maxPercent: 10 }), /melebihi batas 10%/);
  assert.equal(discountProblem(totals, { canGive: true, canApprove: true, maxPercent: 10 }), '');
  assert.match(discountProblem(totals, { canGive: false, canApprove: false, maxPercent: 10 }), /tidak boleh/);
});

test('harga keranjang disamakan dengan katalog terbaru', () => {
  const cart = newCart();
  addItem(cart, kopi, 1, 5);
  assert.deepEqual(syncPrices(cart, new Map([['p1', { price: 20000 }]])), ['Kopi']);
  assert.equal(cart.items[0].price, 20000);
});
