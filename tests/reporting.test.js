import test from 'node:test';
import assert from 'node:assert/strict';
import { chartBuckets, withCosts, buildReport, REPORTS } from '../js/lib/reporting.js';

const now = Date.parse('2026-12-24T10:00:00+07:00');

test('ember grafik harian, mingguan, bulanan bersambungan', () => {
  for (const [kind, n] of [['day', 14], ['week', 8], ['month', 12]]) {
    const b = chartBuckets(kind, now);
    assert.equal(b.length, n);
    for (let i = 1; i < b.length; i++) assert.equal(b[i].from, b[i - 1].to + 1);
    assert.ok(b.at(-1).from <= now && now <= b.at(-1).to);
  }
});

const transactions = [{
  id: 't1', number: 'TRX-1', status: 'paid', createdAt: now, cashierId: 'u1', cashierName: 'Dewi', subtotal: 20000, discount: 0, tax: 0, fee: 0,
  total: 20000, change: 0, payments: [{ method: 'qris', amount: 20000 }], items: [{ key: 'p1', productId: 'p1', name: 'Kopi', price: 20000, qty: 1 }],
}];

test('harga modal ditempel sesuai waktu transaksi', () => {
  const costs = new Map([['p1', [{ at: 0, k: 'p1', c: 7000 }, { at: now + 1, k: 'p1', c: 9000 }]]]);
  assert.equal(withCosts(transactions, [], costs).transactions[0].items[0].cost, 7000);
});

test('semua jenis laporan menghasilkan baris selebar kolomnya', () => {
  const data = {
    transactions, refunds: [], expenses: [{ at: now, name: 'Listrik', category: 'Listrik', userName: 'Dewi', amount: 5000 }],
    items: [{ key: 'p1', name: 'Kopi' }, { key: 'p2', name: 'Teh' }],
    stockRows: [{ branch: 'Pusat', name: 'Kopi', sku: 'K1', qty: 3, min: 1, cost: 7000 }],
    shifts: [{ cashierName: 'Dewi', openedAt: now, closedAt: null, opening: 100000 }],
  };
  for (const type of Object.keys(REPORTS)) {
    const r = buildReport(type, data);
    assert.equal(r.title, REPORTS[type]);
    for (const row of r.rows) assert.equal(row.length, r.columns.length, type);
  }
  assert.equal(buildReport('stock', data).rows[0][6], 21000);
});

test('retur mengurangi barang dan total di laporan kasir dan transaksi', () => {
  const sold = [{ ...transactions[0], status: 'partial_refund', total: 40000, subtotal: 40000,
    items: [{ key: 'p1', productId: 'p1', name: 'Kopi', price: 20000, qty: 2 }],
    refunded: { amount: 20000, qtyByKey: { p1: 1 } } }];
  const data = { transactions: sold, refunds: [], expenses: [] };
  assert.deepEqual(buildReport('cashiers', data).rows[0], ['Dewi', 1, 1, 20000, 20000, 0]);
  assert.match(buildReport('transactions', data).footer[0], /Rp20\.000$/);
});
