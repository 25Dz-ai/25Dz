// Semua hitungan uang ada di sini (fungsi murni, diuji di tests/). Nilai dalam rupiah bulat.
const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
const clamp = (n, lo, hi) => Math.min(Math.max(Number(n) || 0, lo), hi);
const r = Math.round;

export const lineGross = i => r(i.price * i.qty);
export const lineNet = i => lineGross(i) - clamp(i.discount, 0, lineGross(i));

export function computeTotals(cart, settings = {}) {
  const items = cart.items || [];
  const subtotal = sum(items, lineGross);
  const itemDiscount = sum(items, i => clamp(i.discount, 0, lineGross(i)));
  const afterItems = subtotal - itemDiscount;
  const cartDiscount = cart.discountType === 'percent'
    ? r(afterItems * clamp(cart.discountValue, 0, 100) / 100)
    : r(clamp(cart.discountValue, 0, afterItems));
  const afterCart = afterItems - cartDiscount;
  const memberDiscount = r(afterCart * clamp(cart.memberPercent, 0, 100) / 100);
  const afterMember = afterCart - memberDiscount;
  const pointValue = settings.loyalty?.enabled ? Number(settings.loyalty.pointValue) || 0 : 0;
  const pointsUsed = pointValue
    ? Math.floor(clamp(cart.pointsUsed, 0, Math.min(Math.floor(afterMember / pointValue), cart.customerPoints ?? 0)))
    : 0;
  const pointsDiscount = pointsUsed * pointValue;
  const discount = itemDiscount + cartDiscount + memberDiscount + pointsDiscount;
  const fee = r(Math.max(0, Number(cart.fee) || 0));
  const base = subtotal - discount + fee;
  const t = settings.tax || {};
  const rate = t.enabled ? Number(t.rate) || 0 : 0;
  const taxInclusive = !!t.inclusive;
  const tax = rate ? (taxInclusive ? r(base * rate / (100 + rate)) : r(base * rate / 100)) : 0;
  const total = taxInclusive ? base : base + tax;
  return {
    subtotal, itemDiscount, cartDiscount, memberDiscount, pointsUsed, pointsDiscount,
    discount, fee, taxRate: rate, taxInclusive, tax, total, count: sum(items, i => i.qty),
  };
}

export function settle(total, payments) {
  const nonCash = sum(payments.filter(p => p.method !== 'cash'), p => r(p.amount));
  const cash = sum(payments.filter(p => p.method === 'cash'), p => r(p.amount));
  const paid = nonCash + cash;
  let error = '';
  if (payments.some(p => !(p.amount >= 0))) error = 'Nominal pembayaran tidak valid';
  else if (nonCash > total) error = 'Pembayaran non-tunai melebihi total';
  else if (paid < total) error = 'Uang pembayaran masih kurang';
  return { paid, change: Math.max(0, paid - total), remaining: Math.max(0, total - paid), error };
}

export const cashPortion = tx =>
  sum((tx.payments || []).filter(p => p.method === 'cash'), p => p.amount) - (tx.change || 0);

// Harga modal yang berlaku untuk barang `key` pada waktu `at` (riwayat: [{at, k, c}]).
export function costAt(history, key, at = Date.now()) {
  if (!history) return 0;
  const mine = history.filter(e => e.k === key).sort((a, b) => a.at - b.at);
  if (!mine.length) return 0;
  return (mine.filter(e => e.at <= at).pop() || mine[0]).c;
}

// Poin yang didapat dari sebuah penjualan.
export const pointsEarned = (total, settings) =>
  settings?.loyalty?.enabled && settings.loyalty.spendPerPoint > 0 ? Math.floor(total / settings.loyalty.spendPerPoint) : 0;

// Nilai retur: diskon, biaya, dan pajak dibagi proporsional ke tiap barang.
export function refundQuote(tx, qtyByKey) {
  const prev = tx.refunded?.qtyByKey || {};
  const sumNet = sum(tx.items, lineNet);
  let amountRaw = 0, cost = 0, allTaken = true;
  const lines = [];
  for (const i of tx.items) {
    const left = i.qty - (prev[i.key] || 0);
    const q = clamp(qtyByKey[i.key], 0, left);
    if (q < left) allTaken = false;
    if (!q) continue;
    const amount = sumNet ? tx.total * (lineNet(i) / sumNet) * (q / i.qty) : 0;
    amountRaw += amount;
    cost += r((i.cost || 0) * q);
    lines.push({ key: i.key, productId: i.productId || '', name: i.name, qty: q, amount: r(amount), cost: r((i.cost || 0) * q), trackStock: !!i.trackStock });
  }
  const already = tx.refunded?.amount || 0;
  const amount = lines.length ? (allTaken ? tx.total - already : Math.min(r(amountRaw), tx.total - already)) : 0;
  const tax = tx.total ? r((tx.tax || 0) * amount / tx.total) : 0;
  return { lines, amount, tax, cost, full: allTaken };
}

const SOLD = new Set(['paid', 'partial_refund', 'refunded']);
export const isSale = tx => SOLD.has(tx.status);

export function summarize(transactions, refunds = [], expenses = []) {
  const sales = transactions.filter(isSale);
  const returns = refunds.filter(x => x.type === 'refund');
  const omzet = sum(sales, t => t.subtotal);
  const discount = sum(sales, t => t.discount);
  const tax = sum(sales, t => t.tax);
  const fee = sum(sales, t => t.fee);
  const refundAmount = sum(returns, x => x.amount);
  const netSales = sum(sales, t => t.total - t.tax) - sum(returns, x => x.amount - (x.tax || 0));
  const cogs = sum(sales, t => sum(t.items, i => r((i.cost || 0) * i.qty))) - sum(returns, x => (x.restock ? x.cost : 0));
  const expense = sum(expenses.filter(e => !e.deletedAt), e => e.amount);
  const grossProfit = netSales - cogs;
  return {
    count: sales.length, omzet, discount, tax, fee, refundAmount, netSales, cogs,
    grossProfit, expense, netProfit: grossProfit - expense,
    items: sum(sales, t => sum(t.items, i => i.qty)),
  };
}

export function productSales(transactions, refunds = []) {
  const map = new Map();
  const row = (key, name) => {
    if (!map.has(key)) map.set(key, { key, name, qty: 0, revenue: 0, cost: 0 });
    return map.get(key);
  };
  for (const t of transactions.filter(isSale)) {
    for (const i of t.items) {
      const x = row(i.key, i.name);
      x.qty += i.qty;
      x.revenue += lineNet(i);
      x.cost += r((i.cost || 0) * i.qty);
    }
  }
  for (const f of refunds.filter(x => x.type === 'refund')) {
    for (const l of f.items || []) {
      const x = row(l.key, l.name);
      x.qty -= l.qty;
      x.revenue -= l.amount;
      if (f.restock) x.cost -= l.cost;
    }
  }
  return [...map.values()];
}

export function shiftRecap(shift, transactions, cashMoves, refunds) {
  const sold = transactions.filter(t => t.status !== 'pending');
  const cashSales = sum(sold, cashPortion);
  const cashRefunds = sum(refunds.filter(x => x.method === 'cash'), x => x.cashAmount ?? x.amount);
  const cashIn = sum(cashMoves.filter(m => m.type === 'in'), m => m.amount);
  const cashOut = sum(cashMoves.filter(m => m.type === 'out'), m => m.amount);
  const expenses = sum(cashMoves.filter(m => m.type === 'expense'), m => m.amount);
  const byMethod = {};
  for (const t of transactions.filter(isSale)) {
    for (const p of t.payments || []) {
      const amt = p.method === 'cash' ? p.amount - (t.change || 0) : p.amount;
      byMethod[p.method] = (byMethod[p.method] || 0) + amt;
    }
  }
  return {
    opening: shift.opening || 0, cashSales, cashRefunds, cashIn, cashOut, expenses, byMethod,
    txCount: transactions.filter(isSale).length,
    salesTotal: sum(transactions.filter(isSale), t => t.total),
    expected: (shift.opening || 0) + cashSales - cashRefunds + cashIn - cashOut - expenses,
  };
}
