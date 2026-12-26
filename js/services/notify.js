// Pusat notifikasi per cabang.
import { db, collection, doc, onSnapshot, writeBatch, query, orderBy, limit, arrayUnion } from '../core/firebase.js';
import { state } from '../core/state.js';
import { can, ownOnly } from '../core/permissions.js';
import { commitWrite } from '../core/sync.js';

export const TYPE_LABELS = {
  low: 'Stok menipis', out: 'Stok habis', sale: 'Transaksi', cancel: 'Pembatalan', refund: 'Refund',
  shift: 'Shift', price: 'Harga', admin: 'Aktivitas admin', expense: 'Pengeluaran',
};

export function visible(n) {
  if (n.type === 'admin') return can('audit') || can('settings');
  if (n.type === 'expense') return can('expenses');
  if (n.type === 'shift') return can('shifts', 'approve') || can('reports');
  if (n.type === 'sale' && ownOnly()) return n.by === state.user.uid;
  return true;
}

export const isUnread = n => !n.readBy?.includes(state.user.uid);

export function watchNotifications(branchId, cb, onError = err => console.warn('Notifikasi tidak terbaca', err.code)) {
  const q = query(collection(db, 'branches', branchId, 'notifications'), orderBy('at', 'desc'), limit(60));
  return onSnapshot(q, snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(visible)), onError);
}

export function markRead(branchId, ids) {
  if (!ids.length) return Promise.resolve();
  const batch = writeBatch(db);
  for (const id of ids) batch.update(doc(db, 'branches', branchId, 'notifications', id), { readBy: arrayUnion(state.user.uid) });
  return commitWrite(batch.commit());
}
