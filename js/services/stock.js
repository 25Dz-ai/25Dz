// Stok per cabang dan riwayat mutasinya.
import { db, collection, doc, getDocs, onSnapshot, runTransaction, writeBatch, increment, query, where, orderBy, limit } from '../core/firebase.js';
import { commitWrite } from '../core/sync.js';
import { addAudit, addNotification, me } from './audit.js';
import { newId } from '../lib/ids.js';
import { num } from '../lib/format.js';
import { MOVEMENT_TYPES } from '../config/app.js';

export const round3 = n => Math.round(n * 1000) / 1000;
export const requireOnline = what => {
  if (!navigator.onLine) throw new Error(`${what} butuh koneksi internet.`);
};
export const minOf = (stockDoc, item) => stockDoc?.minStock ?? item?.minStock ?? 0;

export const stockRef = (branchId, key, database = db) => doc(database, 'branches', branchId, 'stock', key);

export function watchStock(branchId, cb, onError) {
  return onSnapshot(collection(db, 'branches', branchId, 'stock'),
    snap => cb(new Map(snap.docs.map(d => [d.id, d.data()]))), onError);
}

export async function fetchStock(branchId) {
  const snap = await getDocs(collection(db, 'branches', branchId, 'stock'));
  return new Map(snap.docs.map(d => [d.id, d.data()]));
}

export function stockAlert(writer, branchId, name, before, after, min, actor = me()) {
  if (after <= 0 && before > 0) addNotification(writer, branchId, 'out', `Stok ${name} habis`, '', actor);
  else if (after <= min && before > min) addNotification(writer, branchId, 'low', `${name} hampir habis`, `Sisa ${num(after)}`, actor);
}

export function writeMovement(writer, branchId, id, data, actor = me()) {
  writer.set(doc(actor.db, 'branches', branchId, 'movements', id), { ...data, userId: actor.uid, userName: actor.name, at: Date.now() });
}

const summary = (type, moved) =>
  `${MOVEMENT_TYPES[type]}: ${moved.map(m => `${m.name} ${m.delta > 0 ? '+' : ''}${num(m.delta)}`).join(', ')}`.slice(0, 500);

// lines: [{ item, delta }] atau [{ item, set }]
export async function changeStock({ branchId, type, reason, lines, ref = '' }) {
  requireOnline('Perubahan stok');
  await runTransaction(db, async t => {
    const snaps = await Promise.all(lines.map(l => t.get(stockRef(branchId, l.item.key))));
    const moved = [];
    lines.forEach((l, i) => {
      const cur = snaps[i].data();
      const before = cur?.qty || 0;
      const after = round3(l.set ?? before + l.delta);
      if (after < 0 && type !== 'opname') throw new Error(`Stok ${l.item.name} tidak cukup (tersedia ${num(before)}).`);
      if (after === before) return;
      t.set(stockRef(branchId, l.item.key), { productId: l.item.productId, variantId: l.item.variantId, qty: after, updatedAt: Date.now() }, { merge: true });
      moved.push({ key: l.item.key, productId: l.item.productId, name: l.item.name, before, after, delta: round3(after - before) });
      stockAlert(t, branchId, l.item.name, before, after, minOf(cur, l.item));
    });
    if (!moved.length) return;
    writeMovement(t, branchId, newId(), { type, reason, ref, lines: moved });
    addAudit(t, 'Perubahan stok', summary(type, moved), moved.map(m => ({ barang: m.name, stok: m.before })), moved.map(m => ({ barang: m.name, stok: m.after })));
  });
}

export async function transferStock({ from, to, fromName, toName, reason, lines }) {
  requireOnline('Transfer stok');
  if (from === to) throw new Error('Cabang tujuan harus berbeda.');
  await runTransaction(db, async t => {
    const src = await Promise.all(lines.map(l => t.get(stockRef(from, l.item.key))));
    const dst = await Promise.all(lines.map(l => t.get(stockRef(to, l.item.key))));
    const out = [], into = [];
    lines.forEach((l, i) => {
      const a = src[i].data()?.qty || 0, b = dst[i].data()?.qty || 0;
      if (a < l.qty) throw new Error(`Stok ${l.item.name} tidak cukup (tersedia ${num(a)}).`);
      const base = { productId: l.item.productId, variantId: l.item.variantId, updatedAt: Date.now() };
      t.set(stockRef(from, l.item.key), { ...base, qty: round3(a - l.qty) }, { merge: true });
      t.set(stockRef(to, l.item.key), { ...base, qty: round3(b + l.qty) }, { merge: true });
      const row = { key: l.item.key, productId: l.item.productId, name: l.item.name };
      out.push({ ...row, before: a, after: round3(a - l.qty), delta: -l.qty });
      into.push({ ...row, before: b, after: round3(b + l.qty), delta: l.qty });
      stockAlert(t, from, l.item.name, a, round3(a - l.qty), minOf(src[i].data(), l.item));
    });
    const ref = `${fromName} ke ${toName}`;
    writeMovement(t, from, newId(), { type: 'transfer_out', reason, ref, lines: out });
    writeMovement(t, to, newId(), { type: 'transfer_in', reason, ref, lines: into });
    addAudit(t, 'Perubahan stok', `Transfer ${ref}: ${lines.map(l => `${l.item.name} ${num(l.qty)}`).join(', ')}`);
  });
}

export async function setMinStock(branchId, item, min) {
  const batch = writeBatch(db);
  batch.set(stockRef(branchId, item.key), { productId: item.productId, variantId: item.variantId, minStock: min, qty: increment(0), updatedAt: Date.now() }, { merge: true });
  addAudit(batch, 'Perubahan stok', `Minimum stok ${item.name}: ${num(min)}`);
  return commitWrite(batch.commit());
}

export async function fetchMovements(branchId, from, to) {
  const snap = await getDocs(query(collection(db, 'branches', branchId, 'movements'),
    where('at', '>=', from), where('at', '<=', to), orderBy('at', 'desc'), limit(500)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
