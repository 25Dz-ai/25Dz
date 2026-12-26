import { db, collection, doc, getDocs, onSnapshot, writeBatch, query, where } from '../core/firebase.js';
import { state } from '../core/state.js';
import { ownOnly, myBranches } from '../core/permissions.js';
import { commitWrite } from '../core/sync.js';
import { addAudit, clean } from './audit.js';
import { newId } from '../lib/ids.js';

export const MEMBER_LABELS = { none: 'Bukan member', silver: 'Silver', gold: 'Gold' };

export function watchCustomers(cb, onError) {
  return onSnapshot(collection(db, 'customers'), snap => {
    cb(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(c => !c.deletedAt).sort((a, b) => a.name.localeCompare(b.name, 'id')));
  }, onError);
}

export async function saveCustomer(data, existing) {
  const id = existing?.id || newId();
  const batch = writeBatch(db);
  const ref = doc(db, 'customers', id);
  const base = clean({ ...data, updatedAt: Date.now() });
  const full = existing ? base : { points: 0, totalSpent: 0, txCount: 0, joinedAt: Date.now(), deletedAt: 0, member: 'none', ...base };
  if (existing) batch.update(ref, base); else batch.set(ref, full);
  addAudit(batch, existing ? 'Edit pelanggan' : 'Tambah pelanggan', data.name);
  const res = await commitWrite(batch.commit());
  return { id, ...res, customer: { id, ...existing, ...full } };
}

export function removeCustomer(c) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'customers', c.id), { deletedAt: Date.now(), updatedAt: Date.now() });
  addAudit(batch, 'Hapus pelanggan', c.name);
  return commitWrite(batch.commit());
}

export async function purchaseHistory(customerId) {
  const lists = await Promise.all(myBranches().map(async b => {
    const cons = [where('customerId', '==', customerId)];
    if (ownOnly()) cons.push(where('cashierId', '==', state.user.uid));
    const snap = await getDocs(query(collection(db, 'branches', b.id, 'transactions'), ...cons));
    return snap.docs.map(d => ({ ...d.data(), id: d.id, branchName: b.name }));
  }));
  return lists.flat().sort((a, b) => b.createdAt - a.createdAt);
}
