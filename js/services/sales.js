// Penjualan: bayar (online atomik, offline antre), lunasi, batalkan, refund, tahan.
import {
  db, collection, doc, getDoc, getDocs, onSnapshot, runTransaction, writeBatch, query, where, orderBy, increment, arrayUnion, serverTimestamp,
} from '../core/firebase.js';
import { state, branch } from '../core/state.js';
import { ownOnly } from '../core/permissions.js';
import { addToOutbox, removeFromOutbox, markFailed, commitWrite } from '../core/sync.js';
import { addAudit, addNotification, clean, me } from './audit.js';
import { stockAlert, writeMovement, stockRef, round3, requireOnline } from './stock.js';
import { computeTotals, settle, pointsEarned, refundQuote, cashPortion } from '../lib/calc.js';
import { newId, txNumber, deviceCode } from '../lib/ids.js';
import { dateKey, num, rupiah } from '../lib/format.js';
import { errorText } from '../ui/states.js';

export function qtyByKey(items) {
  const m = {};
  for (const i of items) if (i.trackStock) m[i.key] = round3((m[i.key] || 0) + i.qty);
  return m;
}

const at = (database, branchId, ...path) => doc(database, 'branches', branchId, ...path);
const history = (action, note, actor) => arrayUnion({ at: Date.now(), by: actor.uid, byName: actor.name, action, note: note || '' });

function buildSale(cart, payments, { pending, shiftId }) {
  const s = state.settings;
  const totals = computeTotals(cart, s);
  const pay = settle(totals.total, pending ? [] : payments);
  if (!cart.items.length) throw new Error('Keranjang masih kosong.');
  if (!pending && pay.error) throw new Error(pay.error);
  const now = Date.now();
  const { count, ...money } = totals;
  return clean({
    id: cart.id, branchId: state.branchId, cashierId: state.user.uid, cashierName: state.profile.name, shiftId: shiftId || '',
    customerId: cart.customer?.id || '', customerName: cart.customer?.name || '',
    items: cart.items.map(i => ({
      key: i.key, productId: i.productId || '', variantId: i.variantId || '', name: i.name, qty: i.qty, price: i.price,
      discount: i.discount || 0, unit: i.unit || '', trackStock: !!i.trackStock,
    })),
    qtyByKey: qtyByKey(cart.items),
    ...money,
    discountType: cart.discountType || 'amount', discountValue: cart.discountValue || 0,
    pointsEarned: cart.customer ? pointsEarned(totals.total, s) : 0,
    payments: pending ? [] : payments.filter(p => p.amount > 0).map(p => ({ method: p.method, amount: Math.round(p.amount), ref: p.ref || '' })),
    paid: pending ? 0 : pay.paid,
    change: pending ? 0 : pay.change,
    status: pending ? 'pending' : 'paid',
    note: cart.note || '', offline: false, createdAt: now, day: dateKey(now), history: [], refunded: { amount: 0, qtyByKey: {} },
  });
}

export async function checkout(cart, payments, { pending = false, shift = null, stock = new Map() } = {}) {
  const sale = buildSale(cart, payments, { pending, shiftId: shift?.id });
  const mins = Object.fromEntries(cart.items.map(i => [i.key, i.minStock || 0]));
  if (navigator.onLine) {
    try {
      return { sale: await checkoutOnline(sale, mins), queued: false };
    } catch (e) {
      if (!['unavailable', 'deadline-exceeded'].includes(e.code)) throw e;
    }
  }
  return checkoutOffline(sale, stock);
}

async function checkoutOnline(sale, mins) {
  const { branchId, id: txId } = sale;
  let result;
  await runTransaction(db, async t => {
    const txRef = at(db, branchId, 'transactions', txId);
    const existing = await t.get(txRef);
    if (existing.exists()) { result = existing.data(); return; } // kirim ulang: tidak dibuat dua kali

    const keys = Object.keys(sale.qtyByKey);
    const counterRef = at(db, branchId, 'counters', sale.day);
    const [counter, ...stocks] = await Promise.all([t.get(counterRef), ...keys.map(k => t.get(stockRef(branchId, k)))]);
    const custRef = sale.customerId ? doc(db, 'customers', sale.customerId) : null;
    const cust = custRef ? (await t.get(custRef)).data() : null;

    const lines = keys.map((key, i) => {
      const cur = stocks[i].data();
      const item = sale.items.find(x => x.key === key);
      const before = cur?.qty || 0;
      const qty = sale.qtyByKey[key];
      if (before + 1e-9 < qty) throw new Error(`Stok ${item.name} tidak cukup (tersedia ${num(before)}).`);
      return { key, productId: item.productId, variantId: item.variantId, name: item.name, before, after: round3(before - qty), delta: -qty, min: cur?.minStock ?? mins[key] };
    });
    if (sale.pointsUsed > (cust?.points || 0)) throw new Error('Poin pelanggan tidak cukup.');

    const seq = (counter.data()?.seq || 0) + 1;
    const number = txNumber(state.settings.txTemplate, { date: sale.day, seq, branchCode: branch()?.code });
    result = { ...sale, number };

    t.set(counterRef, { seq });
    t.set(txRef, { ...result, serverAt: serverTimestamp() });
    for (const l of lines) {
      t.set(stockRef(branchId, l.key), { productId: l.productId, variantId: l.variantId, qty: l.after, updatedAt: Date.now(), lastTxId: txId }, { merge: true });
      stockAlert(t, branchId, l.name, l.before, l.after, l.min);
    }
    if (lines.length) writeMovement(t, branchId, txId, { type: 'sale', reason: 'Penjualan', ref: number, lines: lines.map(({ min, ...l }) => l) });
    if (cust) {
      t.update(custRef, {
        txCount: (cust.txCount || 0) + 1, totalSpent: (cust.totalSpent || 0) + sale.total,
        points: (cust.points || 0) - sale.pointsUsed + sale.pointsEarned, lastTx: { branchId, id: txId }, updatedAt: Date.now(),
      });
    }
    addAudit(t, 'Transaksi', `${number} ${rupiah(sale.total)}`, null, { total: sale.total, status: sale.status });
    if (state.settings.notifySales) addNotification(t, branchId, 'sale', `Transaksi ${number} berhasil`, `${rupiah(sale.total)} oleh ${sale.cashierName}`);
  });
  return result;
}

function nextLocalSeq(day) {
  const key = `pos.seq.${day}`;
  const n = (Number(localStorage.getItem(key)) || 0) + 1;
  localStorage.setItem(key, String(n));
  return n;
}

// Tulis penjualan sebagai satu batch (dipakai saat offline dan saat kirim ulang).
export function sendSaleBatch(sale, stock = new Map()) {
  const { branchId, id: txId } = sale;
  const batch = writeBatch(db);
  batch.set(at(db, branchId, 'transactions', txId), { ...sale, serverAt: serverTimestamp() });
  const lines = [];
  for (const [key, qty] of Object.entries(sale.qtyByKey)) {
    const item = sale.items.find(x => x.key === key);
    batch.set(stockRef(branchId, key), { productId: item.productId, variantId: item.variantId, qty: increment(-qty), updatedAt: Date.now(), lastTxId: txId }, { merge: true });
    const before = stock.get(key)?.qty || 0;
    lines.push({ key, productId: item.productId, name: item.name, before, after: round3(before - qty), delta: -qty });
  }
  if (lines.length) writeMovement(batch, branchId, txId, { type: 'sale', reason: 'Penjualan (offline)', ref: sale.number, lines });
  if (sale.customerId) {
    batch.update(doc(db, 'customers', sale.customerId), {
      txCount: increment(1), totalSpent: increment(sale.total), points: increment(sale.pointsEarned - sale.pointsUsed),
      lastTx: { branchId, id: txId }, updatedAt: Date.now(),
    });
  }
  addAudit(batch, 'Transaksi', `${sale.number} ${rupiah(sale.total)} (offline)`);
  batch.commit().then(() => removeFromOutbox(txId)).catch(e => markFailed(txId, errorText(e)));
}

function checkoutOffline(base, stock) {
  const number = txNumber(state.settings.txTemplate, { date: base.day, seq: nextLocalSeq(base.day), branchCode: branch()?.code, device: deviceCode() });
  const sale = { ...base, number, offline: true };
  addToOutbox({ txId: sale.id, branchId: sale.branchId, number, total: sale.total, at: sale.createdAt, shiftId: sale.shiftId, sale });
  sendSaleBatch(sale, stock);
  return { sale, queued: true };
}

export async function confirmPayment(tx, payments, shiftId) {
  const pay = settle(tx.total, payments);
  if (pay.error) throw new Error(pay.error);
  const batch = writeBatch(db);
  batch.update(at(db, tx.branchId, 'transactions', tx.id), {
    status: 'paid', payments: payments.filter(p => p.amount > 0), paid: pay.paid, change: pay.change, paidAt: Date.now(),
    shiftId: shiftId || tx.shiftId || '', history: history('Pembayaran diterima', '', me()),
  });
  addAudit(batch, 'Transaksi', `${tx.number} dilunasi`, { status: 'pending' }, { status: 'paid' });
  return commitWrite(batch.commit());
}

// Data yang dibaca bersama oleh pembatalan dan refund.
async function readForReturn(t, actor, tx, keys) {
  const txRef = at(actor.db, tx.branchId, 'transactions', tx.id);
  const cur = (await t.get(txRef)).data();
  if (!cur) throw new Error('Transaksi belum ada di server.');
  const list = keys(cur);
  const stocks = await Promise.all(list.map(k => t.get(stockRef(tx.branchId, k, actor.db))));
  const custRef = cur.customerId ? doc(actor.db, 'customers', cur.customerId) : null;
  const custSnap = custRef ? await t.get(custRef) : null;
  return { txRef, cur, keys: list, stocks, custRef, cust: custSnap?.exists() ? custSnap.data() : null };
}

function restock(t, actor, branchId, keys, stocks, qtyOf, itemOf, type, ref, reason) {
  const lines = [];
  keys.forEach((key, i) => {
    const qty = qtyOf(key);
    if (!qty) return;
    const item = itemOf(key);
    const before = stocks[i].data()?.qty || 0;
    t.set(stockRef(branchId, key, actor.db), { productId: item.productId, variantId: item.variantId || '', qty: round3(before + qty), updatedAt: Date.now() }, { merge: true });
    lines.push({ key, productId: item.productId, name: item.name, before, after: round3(before + qty), delta: qty });
  });
  if (lines.length) writeMovement(t, branchId, newId(), { type, reason, ref, lines }, actor);
}

export async function cancelSale(tx, reason, { actor = me(), shiftId = '' } = {}) {
  requireOnline('Pembatalan');
  await runTransaction(actor.db, async t => {
    const r = await readForReturn(t, actor, tx, cur => Object.keys(cur.qtyByKey || {}));
    const { cur } = r;
    if (!['paid', 'pending'].includes(cur.status)) throw new Error('Transaksi ini tidak bisa dibatalkan.');
    t.update(r.txRef, { status: 'cancelled', cancelReason: reason, history: history('Dibatalkan', reason, actor) });
    const paid = cur.status === 'paid';
    const cash = paid ? cashPortion(cur) : 0;
    t.set(at(actor.db, tx.branchId, 'refunds', newId()), {
      type: 'cancel', txId: tx.id, txNumber: cur.number, txAt: cur.createdAt, amount: paid ? cur.total : 0, tax: paid ? cur.tax : 0,
      items: [], method: cash ? 'cash' : cur.payments?.[0]?.method || 'cash', cashAmount: cash, restock: true, reason,
      userId: actor.uid, userName: actor.name, cashierId: state.user.uid, shiftId, createdAt: Date.now(),
    });
    restock(t, actor, tx.branchId, r.keys, r.stocks, k => cur.qtyByKey[k], k => cur.items.find(i => i.key === k), 'cancel', cur.number, reason);
    if (r.cust) {
      t.update(r.custRef, {
        txCount: Math.max(0, (r.cust.txCount || 0) - 1), totalSpent: Math.max(0, (r.cust.totalSpent || 0) - cur.total),
        points: Math.max(0, (r.cust.points || 0) - cur.pointsEarned + cur.pointsUsed), updatedAt: Date.now(),
      });
    }
    addAudit(t, 'Pembatalan transaksi', `${cur.number}: ${reason}`, { status: cur.status }, { status: 'cancelled' }, actor);
    addNotification(t, tx.branchId, 'cancel', `Transaksi ${cur.number} dibatalkan`, reason, actor);
  });
}

export async function refundSale(tx, qtyMap, { method, restockItems, reason, actor = me(), shiftId = '' }) {
  requireOnline('Refund');
  let amount = 0;
  await runTransaction(actor.db, async t => {
    const r = await readForReturn(t, actor, tx, cur => Object.keys(cur.qtyByKey || {}));
    const { cur } = r;
    if (!['paid', 'partial_refund'].includes(cur.status)) throw new Error('Transaksi ini tidak bisa direfund.');
    const quote = refundQuote(cur, qtyMap);
    if (!quote.lines.length) throw new Error('Pilih jumlah barang yang diretur.');
    amount = quote.amount;
    const prev = cur.refunded || { amount: 0, qtyByKey: {} };
    const merged = { ...prev.qtyByKey };
    for (const l of quote.lines) merged[l.key] = round3((merged[l.key] || 0) + l.qty);
    t.update(r.txRef, {
      status: quote.full ? 'refunded' : 'partial_refund', refunded: { amount: prev.amount + quote.amount, qtyByKey: merged },
      history: history(`Refund ${rupiah(quote.amount)}`, reason, actor),
    });
    t.set(at(actor.db, tx.branchId, 'refunds', newId()), {
      type: 'refund', txId: tx.id, txNumber: cur.number, txAt: cur.createdAt, amount: quote.amount, tax: quote.tax,
      items: quote.lines.map(({ cost, ...l }) => l), method, cashAmount: method === 'cash' ? quote.amount : 0, restock: restockItems, reason,
      userId: actor.uid, userName: actor.name, cashierId: state.user.uid, shiftId, createdAt: Date.now(),
    });
    if (restockItems) {
      const back = Object.fromEntries(quote.lines.filter(l => l.trackStock).map(l => [l.key, l.qty]));
      restock(t, actor, tx.branchId, r.keys, r.stocks, k => back[k], k => cur.items.find(i => i.key === k), 'refund', cur.number, reason);
    }
    if (r.cust) {
      const lost = cur.total ? Math.floor(cur.pointsEarned * quote.amount / cur.total) : 0;
      t.update(r.custRef, {
        totalSpent: Math.max(0, (r.cust.totalSpent || 0) - quote.amount), points: Math.max(0, (r.cust.points || 0) - lost), updatedAt: Date.now(),
      });
    }
    addAudit(t, 'Refund', `${cur.number} ${rupiah(quote.amount)}: ${reason}`, { status: cur.status }, { jumlah: quote.amount }, actor);
    addNotification(t, tx.branchId, 'refund', `Refund ${cur.number}`, rupiah(quote.amount), actor);
  });
  return amount;
}

const rows = (snap, branchId) => snap.docs.map(d => ({ ...d.data(), id: d.id, branchId }));

// Query transaksi/refund satu cabang untuk rentang waktu. Role "hanya milik sendiri"
// wajib menyaring cashierId, kalau tidak server menolak seluruh query.
function salesQuery(branchId, name, from, to) {
  const col = collection(db, 'branches', branchId, name);
  const range = [where('createdAt', '>=', from), where('createdAt', '<=', to), orderBy('createdAt', 'desc')];
  if (!ownOnly()) return query(col, ...range);
  const mine = where('cashierId', '==', state.user.uid);
  // Waktu refund disaring di aplikasi supaya tidak butuh indeks tambahan.
  return name === 'refunds' ? query(col, mine) : query(col, mine, ...range);
}
const inRange = (from, to) => r => r.createdAt >= from && r.createdAt <= to;

export async function fetchSales(branchIds, from, to) {
  const lists = await Promise.all(branchIds.map(async b => rows(await getDocs(salesQuery(b, 'transactions', from, to)), b)));
  return lists.flat().sort((a, b) => b.createdAt - a.createdAt);
}

export async function fetchRefunds(branchIds, from, to) {
  const lists = await Promise.all(branchIds.map(async b => rows(await getDocs(salesQuery(b, 'refunds', from, to)), b).filter(inRange(from, to))));
  return lists.flat();
}

export const watchSalesRange = (branchId, name, from, to, cb, onError) =>
  onSnapshot(salesQuery(branchId, name, from, to), snap => cb(rows(snap, branchId).filter(inRange(from, to))), onError);

export async function fetchSale(branchId, id) {
  const snap = await getDoc(at(db, branchId, 'transactions', id));
  return snap.exists() ? { ...snap.data(), id, branchId } : null;
}

export function holdCart(cart, label) {
  const batch = writeBatch(db);
  batch.set(at(db, state.branchId, 'held', cart.id), clean({
    cashierId: state.user.uid, cashierName: state.profile.name, name: label, at: Date.now(), cart,
  }));
  return commitWrite(batch.commit());
}

export async function fetchHeld() {
  const col = collection(db, 'branches', state.branchId, 'held');
  const snap = await getDocs(ownOnly() ? query(col, where('cashierId', '==', state.user.uid)) : col);
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
}

export function deleteHeld(id) {
  const batch = writeBatch(db);
  batch.delete(at(db, state.branchId, 'held', id));
  return commitWrite(batch.commit());
}
