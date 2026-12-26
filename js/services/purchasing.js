// Supplier, purchase order, penerimaan barang, pembayaran ke supplier.
import { db, collection, doc, getDocs, onSnapshot, writeBatch, runTransaction, query, where, orderBy, limit, arrayUnion } from '../core/firebase.js';
import { myBranches } from '../core/permissions.js';
import { commitWrite } from '../core/sync.js';
import { addAudit, clean, me } from './audit.js';
import { stockRef, writeMovement, requireOnline, round3 } from './stock.js';
import { newId } from '../lib/ids.js';
import { dateKey, rupiah, num } from '../lib/format.js';

export const PO_STATUS = { draft: 'Draf', ordered: 'Dipesan', received: 'Diterima', cancelled: 'Dibatalkan' };
export const PAY_STATUS = { unpaid: 'Belum dibayar', partial: 'Dibayar sebagian', paid: 'Lunas' };

export function watchSuppliers(cb, onError) {
  return onSnapshot(collection(db, 'suppliers'), snap => {
    cb(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => !s.deletedAt).sort((a, b) => a.name.localeCompare(b.name, 'id')));
  }, onError);
}

export function saveSupplier(data, existing) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'suppliers', existing?.id || newId()), clean({ ...data, deletedAt: 0, updatedAt: Date.now() }));
  addAudit(batch, existing ? 'Edit supplier' : 'Tambah supplier', data.name);
  return commitWrite(batch.commit());
}

export function removeSupplier(s) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'suppliers', s.id), { deletedAt: Date.now() });
  addAudit(batch, 'Hapus supplier', s.name);
  return commitWrite(batch.commit());
}

const poRef = po => doc(db, 'branches', po.branchId, 'purchaseOrders', po.id);

export async function listPurchaseOrders(branchId) {
  const snap = await getDocs(query(collection(db, 'branches', branchId, 'purchaseOrders'), orderBy('createdAt', 'desc'), limit(200)));
  return snap.docs.map(d => ({ ...d.data(), id: d.id, branchId }));
}

export async function supplierOrders(supplierId) {
  const lists = await Promise.all(myBranches().map(async b => {
    const snap = await getDocs(query(collection(db, 'branches', b.id, 'purchaseOrders'), where('supplierId', '==', supplierId)));
    return snap.docs.map(d => ({ ...d.data(), id: d.id, branchName: b.name }));
  }));
  return lists.flat().sort((a, b) => b.createdAt - a.createdAt);
}

export async function createPurchaseOrder(branchId, { supplier, items, note, status }) {
  const id = newId();
  const number = `PO-${dateKey().replaceAll('-', '')}-${newId(4)}`;
  const total = items.reduce((a, i) => a + Math.round(i.qty * i.cost), 0);
  const batch = writeBatch(db);
  batch.set(doc(db, 'branches', branchId, 'purchaseOrders', id), {
    number, supplierId: supplier.id, supplierName: supplier.name, items: items.map(i => ({ ...i, received: 0 })), total,
    status, payStatus: 'unpaid', paidAmount: 0, note, createdAt: Date.now(), createdBy: me().name,
  });
  addAudit(batch, 'Buat purchase order', `${number} ${supplier.name} ${rupiah(total)}`);
  await commitWrite(batch.commit());
  return number;
}

export function setOrderStatus(po, status) {
  const batch = writeBatch(db);
  batch.update(poRef(po), { status });
  addAudit(batch, 'Ubah purchase order', `${po.number}: ${PO_STATUS[status]}`, { status: po.status }, { status });
  return commitWrite(batch.commit());
}

export function removeOrder(po) {
  const batch = writeBatch(db);
  batch.delete(poRef(po));
  addAudit(batch, 'Hapus purchase order', po.number, po, null);
  return commitWrite(batch.commit());
}

// qtys: array sejajar dengan po.items (jumlah yang diterima sekarang).
export async function receiveOrder(po, qtys) {
  requireOnline('Penerimaan barang');
  await runTransaction(db, async t => {
    const cur = (await t.get(poRef(po))).data();
    if (cur.status !== 'ordered') throw new Error('Hanya pesanan berstatus Dipesan yang bisa diterima.');
    const picks = cur.items.map((it, i) => ({ it, i, qty: Math.max(0, Math.min(qtys[i] || 0, round3(it.qty - (it.received || 0)))) })).filter(p => p.qty > 0);
    if (!picks.length) throw new Error('Isi jumlah barang yang diterima.');
    const stocks = await Promise.all(picks.map(p => t.get(stockRef(po.branchId, p.it.key))));
    const items = cur.items.map((it, i) => ({ ...it, received: round3((it.received || 0) + (picks.find(p => p.i === i)?.qty || 0)) }));
    const done = items.every(i => i.received >= i.qty);
    t.update(poRef(po), { items, status: done ? 'received' : 'ordered', receivedAt: Date.now(), receivedBy: me().name });

    const lines = [];
    const costs = {};
    picks.forEach((p, n) => {
      const before = stocks[n].data()?.qty || 0;
      t.set(stockRef(po.branchId, p.it.key), { productId: p.it.productId, variantId: p.it.variantId || '', qty: round3(before + p.qty), updatedAt: Date.now() }, { merge: true });
      lines.push({ key: p.it.key, productId: p.it.productId, name: p.it.name, before, after: round3(before + p.qty), delta: p.qty });
      (costs[p.it.productId] ||= []).push({ at: Date.now(), k: p.it.key, c: p.it.cost });
    });
    for (const [productId, entries] of Object.entries(costs)) {
      t.set(doc(db, 'productCosts', productId), { h: arrayUnion(...entries) }, { merge: true });
    }
    writeMovement(t, po.branchId, newId(), { type: 'purchase', reason: `Penerimaan dari ${cur.supplierName}`, ref: cur.number, lines });
    addAudit(t, 'Perubahan stok', `Terima ${cur.number}: ${lines.map(l => `${l.name} +${num(l.delta)}`).join(', ')}`);
  });
}

export async function payOrder(po, amount) {
  requireOnline('Pembayaran supplier');
  await runTransaction(db, async t => {
    const cur = (await t.get(poRef(po))).data();
    const paidAmount = (cur.paidAmount || 0) + amount;
    if (paidAmount > cur.total) throw new Error('Pembayaran melebihi total pembelian.');
    t.update(poRef(po), { paidAmount, payStatus: paidAmount >= cur.total ? 'paid' : 'partial' });
    addAudit(t, 'Pembayaran supplier', `${cur.number} ${rupiah(amount)}`, { dibayar: cur.paidAmount }, { dibayar: paidAmount });
  });
}
