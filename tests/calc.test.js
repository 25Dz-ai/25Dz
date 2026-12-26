import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTotals, settle, cashPortion, costAt, pointsEarned, refundQuote, summarize, productSales, shiftRecap } from '../js/lib/calc.js';

const cart = {
  items: [{ key: 'a', price: 10000, qty: 2 }, { key: 'b', price: 5000, qty: 1, discount: 1000 }],
  discountType: 'percent', discountValue: 10, memberPercent: 5, pointsUsed: 20, customerPoints: 50, fee: 500,
};
const loyalty = { enabled: true, pointValue: 100, spendPerPoint: 10000 };

test('total dengan diskon barang, diskon transaksi, member, poin, biaya, pajak tambahan', () => {
  const t = computeTotals(cart, { loyalty, tax: { enabled: true, rate: 11, inclusive: false } });
  assert.equal(t.subtotal, 25000);
  assert.equal(t.itemDiscount, 1000);
  assert.equal(t.cartDiscount, 2400);
  assert.equal(t.memberDiscount, 1080);
  assert.equal(t.pointsDiscount, 2000);
  assert.equal(t.discount, 6480);
  assert.equal(t.tax, 2092);
  assert.equal(t.total, 19020 + 2092);
});

test('pajak sudah termasuk harga tidak menambah total', () => {
  const t = computeTotals(cart, { loyalty, tax: { enabled: true, rate: 11, inclusive: true } });
  assert.equal(t.total, 19020);
  assert.equal(t.tax, 1885);
});

test('diskon dan poin tidak bisa membuat total negatif', () => {
  const t = computeTotals({ items: [{ price: 1000, qty: 1 }], discountType: 'amount', discountValue: 999999, pointsUsed: 999, customerPoints: 999 }, { loyalty });
  assert.equal(t.total, 0);
  assert.equal(t.pointsUsed, 0);
});

test('pembayaran: kembalian, kurang, dan non-tunai berlebih', () => {
  assert.deepEqual(settle(21112, [{ method: 'cash', amount: 25000 }]), { paid: 25000, change: 3888, remaining: 0, error: '' });
  assert.equal(settle(21112, [{ method: 'transfer', amount: 22000 }]).error, 'Pembayaran non-tunai melebihi total');
  const short = settle(21112, [{ method: 'cash', amount: 20000 }]);
  assert.equal(short.error, 'Uang pembayaran masih kurang');
  assert.equal(short.remaining, 1112);
  assert.equal(settle(100, [{ method: 'cash', amount: -5 }]).error, 'Nominal pembayaran tidak valid');
});

test('porsi tunai = tunai dikurangi kembalian', () => {
  assert.equal(cashPortion({ payments: [{ method: 'cash', amount: 25000 }, { method: 'qris', amount: 5000 }], change: 3888 }), 21112);
});

test('harga modal mengikuti waktu penjualan', () => {
  const h = [{ at: 100, k: 'a', c: 7 }, { at: 200, k: 'a', c: 9 }, { at: 50, k: 'b', c: 3 }];
  assert.equal(costAt(h, 'a', 150), 7);
  assert.equal(costAt(h, 'a', 250), 9);
  assert.equal(costAt(h, 'a', 10), 7);
  assert.equal(costAt(h, 'x', 100), 0);
});

test('poin didapat hanya bila loyalti aktif', () => {
  assert.equal(pointsEarned(55000, { loyalty }), 5);
  assert.equal(pointsEarned(55000, { loyalty: { enabled: false, spendPerPoint: 10000 } }), 0);
});

const tx = {
  status: 'paid', subtotal: 25000, discount: 0, tax: 2750, fee: 0, total: 27750,
  items: [{ key: 'a', name: 'A', price: 10000, qty: 2, cost: 6000, trackStock: true }, { key: 'b', name: 'B', price: 5000, qty: 1, cost: 2000 }],
};

test('retur sebagian dibagi proporsional, retur sisa mengembalikan sisa total', () => {
  const part = refundQuote(tx, { a: 1 });
  assert.equal(part.amount, 11100);
  assert.equal(part.tax, 1100);
  assert.equal(part.full, false);
  assert.equal(refundQuote(tx, { a: 2, b: 1 }).amount, 27750);
  const rest = refundQuote({ ...tx, refunded: { amount: 11100, qtyByKey: { a: 1 } } }, { a: 5, b: 1 });
  assert.equal(rest.amount, 16650);
  assert.equal(rest.full, true);
});

test('ringkasan laba: omzet, bersih, HPP, laba kotor, laba bersih', () => {
  const s = summarize([tx, { status: 'cancelled', subtotal: 999, total: 999, items: [] }],
    [{ type: 'refund', amount: 11100, tax: 1100, cost: 6000, restock: true }], [{ amount: 1000 }, { amount: 5, deletedAt: 1 }]);
  assert.equal(s.count, 1);
  assert.equal(s.omzet, 25000);
  assert.equal(s.netSales, 15000);
  assert.equal(s.cogs, 8000);
  assert.equal(s.grossProfit, 7000);
  assert.equal(s.netProfit, 6000);
});

test('penjualan per produk dikurangi retur', () => {
  const rows = productSales([tx], [{ type: 'refund', restock: false, items: [{ key: 'a', name: 'A', qty: 1, amount: 11100, cost: 6000 }] }]);
  const a = rows.find(r => r.key === 'a');
  assert.equal(a.qty, 1);
  assert.equal(a.revenue, 20000 - 11100);
  assert.equal(a.cost, 12000);
});

test('rekap shift: uang tunai seharusnya', () => {
  const recap = shiftRecap({ opening: 100000 }, [
    { status: 'paid', total: 27750, change: 2250, payments: [{ method: 'cash', amount: 30000 }] },
    { status: 'pending', total: 1, payments: [] },
    { status: 'paid', total: 5000, change: 0, payments: [{ method: 'qris', amount: 5000 }] },
  ], [{ type: 'in', amount: 10000 }, { type: 'out', amount: 5000 }, { type: 'expense', amount: 2000 }], [{ method: 'cash', amount: 11100 }]);
  assert.equal(recap.cashSales, 27750);
  assert.equal(recap.expected, 119650);
  assert.deepEqual(recap.byMethod, { cash: 27750, qris: 5000 });
  assert.equal(recap.txCount, 2);
  assert.equal(recap.salesTotal, 32750);
});
