import { db, collection, doc, getDocs, writeBatch, query, where, orderBy } from '../core/firebase.js';
import { commitWrite } from '../core/sync.js';
import { addAudit, addNotification, clean, me } from './audit.js';
import { newId } from '../lib/ids.js';
import { rupiah } from '../lib/format.js';

export async function fetchExpenses(branchIds, from, to) {
  const lists = await Promise.all(branchIds.map(async b => {
    const snap = await getDocs(query(collection(db, 'branches', b, 'expenses'), where('at', '>=', from), where('at', '<=', to), orderBy('at', 'desc')));
    return snap.docs.map(d => ({ ...d.data(), id: d.id, branchId: b }));
  }));
  return lists.flat().filter(e => !e.deletedAt).sort((a, b) => b.at - a.at);
}

export function saveExpense(branchId, data, existing) {
  const batch = writeBatch(db);
  const ref = doc(db, 'branches', branchId, 'expenses', existing?.id || newId());
  if (existing) batch.update(ref, clean(data));
  else {
    batch.set(ref, clean({ ...data, userId: me().uid, userName: me().name, source: 'manual', deletedAt: 0 }));
    addNotification(batch, branchId, 'expense', `Pengeluaran ${rupiah(data.amount)}`, data.name);
  }
  addAudit(batch, existing ? 'Edit pengeluaran' : 'Tambah pengeluaran', `${data.name} ${rupiah(data.amount)}`,
    existing && { nama: existing.name, nominal: existing.amount }, { nama: data.name, nominal: data.amount });
  return commitWrite(batch.commit());
}

export function removeExpense(e) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'branches', e.branchId, 'expenses', e.id), { deletedAt: Date.now() });
  addAudit(batch, 'Hapus pengeluaran', `${e.name} ${rupiah(e.amount)}`);
  return commitWrite(batch.commit());
}
