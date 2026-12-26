// Penyusun laporan (fungsi murni). Masukan: data mentah, keluaran: {columns, rows, footer}.
import { costAt, summarize, productSales, isSale } from './calc.js';
import { dateKey, dayStart, fmtDate, fmtDateTime, rupiah } from './format.js';
import { PAY_METHODS, TX_STATUS } from '../config/app.js';

const DAY = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const sum = (list, f) => list.reduce((a, x) => a + (f(x) || 0), 0);

export function chartBuckets(kind, now = Date.now()) {
  const today = dateKey(now);
  const start = dayStart(today);
  const short = ms => `${dateKey(ms).slice(8)}/${dateKey(ms).slice(5, 7)}`;
  if (kind === 'day') return Array.from({ length: 14 }, (_, i) => {
    const from = start - (13 - i) * DAY;
    return { from, to: from + DAY - 1, label: short(from) };
  });
  if (kind === 'week') {
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Senin = 0
    const monday = start - weekday * DAY;
    return Array.from({ length: 8 }, (_, i) => {
      const from = monday - (7 - i) * 7 * DAY;
      return { from, to: from + 7 * DAY - 1, label: short(from) };
    });
  }
  const [y, m] = today.split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const first = new Date(Date.UTC(y, m - 12 + i, 1));
    const next = new Date(Date.UTC(y, m - 11 + i, 1));
    return {
      from: dayStart(first.toISOString().slice(0, 10)), to: dayStart(next.toISOString().slice(0, 10)) - 1,
      label: `${MONTHS[first.getUTCMonth()]} ${String(first.getUTCFullYear()).slice(2)}`,
    };
  });
}

// Tempelkan harga modal saat transaksi terjadi ke tiap barang.
export function withCosts(transactions, refunds, costs) {
  const cost = (productId, key, at) => (productId ? costAt(costs.get(productId), key, at) : 0);
  return {
    transactions: transactions.map(t => ({ ...t, items: t.items.map(i => ({ ...i, cost: cost(i.productId, i.key, t.createdAt) })) })),
    refunds: refunds.map(r => {
      const items = (r.items || []).map(l => ({ ...l, cost: Math.round(cost(l.productId, l.key, r.txAt) * l.qty) }));
      return { ...r, items, cost: sum(items, l => l.cost) };
    }),
  };
}

export const REPORTS = {
  profit: 'Laba rugi',
  daily: 'Penjualan per hari',
  transactions: 'Daftar transaksi',
  best: 'Produk terlaris',
  worst: 'Produk paling sedikit terjual',
  stock: 'Stok saat ini',
  payments: 'Metode pembayaran',
  expenses: 'Pengeluaran',
  shifts: 'Shift kasir',
  cashiers: 'Performa kasir',
};

const col = (label, type = '', weight = 1) => ({ label, type, weight });
const money = label => col(label, 'money');
const number = label => col(label, 'number');

const BUILDERS = {
  profit(d) {
    const s = summarize(d.transactions, d.refunds, d.expenses);
    return {
      columns: [col('Komponen', '', 2), money('Nilai')],
      rows: [
        ['Omzet (sebelum diskon dan pajak)', s.omzet], ['Diskon', -s.discount], ['Biaya tambahan', s.fee],
        ['Pengembalian dana (refund)', -s.refundAmount], ['Pajak dipungut (bersih)', s.tax - sum(d.refunds.filter(r => r.type === 'refund'), r => r.tax)],
        ['Pendapatan bersih penjualan (tanpa pajak)', s.netSales], ['HPP', -s.cogs], ['Laba kotor', s.grossProfit],
        ['Pengeluaran operasional', -s.expense], ['Laba bersih', s.netProfit],
      ],
      footer: [`Transaksi berhasil: ${s.count}`],
    };
  },
  daily(d) {
    const days = new Map();
    const bucket = key => days.get(key) || days.set(key, { tx: [], refunds: [], expenses: [] }).get(key);
    d.transactions.forEach(t => bucket(dateKey(t.createdAt)).tx.push(t));
    d.refunds.forEach(r => bucket(dateKey(r.createdAt)).refunds.push(r));
    d.expenses.forEach(e => bucket(dateKey(e.at)).expenses.push(e));
    const rows = [...days.entries()].sort().map(([key, v]) => {
      const s = summarize(v.tx, v.refunds, v.expenses);
      return [fmtDate(dayStart(key)), s.count, s.omzet, s.discount, s.netSales, s.cogs, s.grossProfit, s.expense, s.netProfit];
    });
    const total = summarize(d.transactions, d.refunds, d.expenses);
    return {
      columns: [col('Tanggal'), number('Transaksi'), money('Omzet'), money('Diskon'), money('Bersih'), money('HPP'), money('Laba kotor'), money('Pengeluaran'), money('Laba bersih')],
      rows,
      footer: rows.length ? [`Total bersih ${rupiah(total.netSales)}, laba bersih ${rupiah(total.netProfit)}`] : [],
    };
  },
  transactions(d) {
    return {
      columns: [col('Nomor', '', 1.5), col('Waktu', '', 1.2), col('Kasir'), col('Pembayaran'), col('Status'), money('Total')],
      rows: [...d.transactions].sort((a, b) => a.createdAt - b.createdAt).map(t => [
        t.number, fmtDateTime(t.createdAt), t.cashierName,
        [...new Set((t.payments || []).map(p => PAY_METHODS[p.method]))].join(' + ') || '-', TX_STATUS[t.status], t.total,
      ]),
      footer: [`Total transaksi berhasil setelah refund: ${rupiah(sum(d.transactions.filter(isSale), t => t.total - (t.refunded?.amount || 0)))}`],
    };
  },
  best(d) {
    const rows = productSales(d.transactions, d.refunds).filter(p => p.qty > 0).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
      .map(p => [p.name, p.qty, p.revenue, p.cost, p.revenue - p.cost]);
    return { columns: [col('Produk', '', 2), number('Terjual'), money('Penjualan barang'), money('HPP'), money('Laba kotor')], rows, footer: ['Penjualan barang dihitung sebelum diskon transaksi, biaya, dan pajak.'] };
  },
  worst(d) {
    const sold = new Map(productSales(d.transactions, d.refunds).map(p => [p.key, p]));
    const rows = d.items.map(i => [i.name, sold.get(i.key)?.qty || 0, sold.get(i.key)?.revenue || 0])
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'id')).slice(0, 50);
    return { columns: [col('Produk', '', 2), number('Terjual'), money('Penjualan barang')], rows, footer: ['50 produk aktif dengan penjualan paling sedikit, termasuk yang belum terjual.'] };
  },
  stock(d) {
    const rows = d.stockRows.map(s => [s.branch, s.name, s.sku || '', s.qty, s.min, s.cost, Math.round(Math.max(0, s.qty) * s.cost)]);
    return {
      columns: [col('Cabang'), col('Produk', '', 2), col('SKU'), number('Stok'), number('Minimum'), money('Modal'), money('Nilai stok')],
      rows, footer: [`Nilai stok (harga modal): ${rupiah(sum(rows, r => r[6]))}`],
    };
  },
  payments(d) {
    const m = Object.fromEntries(Object.keys(PAY_METHODS).map(k => [k, { count: 0, in: 0, out: 0 }]));
    for (const t of d.transactions.filter(isSale)) {
      for (const p of t.payments || []) {
        m[p.method].count++;
        m[p.method].in += p.method === 'cash' ? p.amount - (t.change || 0) : p.amount;
      }
    }
    // Transaksi batal sudah tidak dihitung sebagai penjualan, jadi hanya retur yang mengurangi.
    for (const r of d.refunds.filter(x => x.type === 'refund')) m[r.method].out += r.amount;
    const rows = Object.entries(m).filter(([, v]) => v.count || v.out).map(([k, v]) => [PAY_METHODS[k], v.count, v.in, v.out, v.in - v.out]);
    return { columns: [col('Metode'), number('Pembayaran'), money('Diterima'), money('Refund'), money('Bersih')], rows, footer: [`Bersih: ${rupiah(sum(rows, r => r[4]))}`] };
  },
  expenses(d) {
    const rows = [...d.expenses].sort((a, b) => a.at - b.at).map(e => [fmtDate(e.at), e.name, e.category, e.userName, e.amount]);
    return { columns: [col('Tanggal'), col('Nama', '', 2), col('Kategori'), col('Dicatat oleh'), money('Nominal')], rows, footer: [`Total: ${rupiah(sum(rows, r => r[4]))}`] };
  },
  shifts(d) {
    const rows = [...d.shifts].sort((a, b) => a.openedAt - b.openedAt).map(s => [
      s.cashierName, fmtDateTime(s.openedAt), s.closedAt ? fmtDateTime(s.closedAt) : 'Berjalan',
      s.opening, s.recap?.salesTotal ?? '-', s.expected ?? '-', s.actual ?? '-', s.diff ?? '-',
    ]);
    return { columns: [col('Kasir'), col('Buka', '', 1.2), col('Tutup', '', 1.2), money('Modal'), money('Penjualan'), money('Seharusnya'), money('Aktual'), money('Selisih')], rows, footer: [] };
  },
  cashiers(d) {
    const map = new Map();
    for (const t of d.transactions) {
      const x = map.get(t.cashierId) || map.set(t.cashierId, { name: t.cashierName, count: 0, items: 0, total: 0, cancelled: 0 }).get(t.cashierId);
      if (isSale(t)) {
        x.count++;
        x.total += t.total - (t.refunded?.amount || 0);
        x.items += sum(t.items, i => i.qty) - sum(Object.values(t.refunded?.qtyByKey || {}), q => q);
      }
      if (t.status === 'cancelled') x.cancelled++;
    }
    const rows = [...map.values()].sort((a, b) => b.total - a.total).map(x => [x.name, x.count, x.items, x.total, x.count ? Math.round(x.total / x.count) : 0, x.cancelled]);
    return { columns: [col('Kasir', '', 2), number('Transaksi'), number('Barang'), money('Penjualan'), money('Rata-rata'), number('Dibatalkan')], rows, footer: [] };
  },
};

export const buildReport = (type, data) => ({ title: REPORTS[type], ...BUILDERS[type](data) });
