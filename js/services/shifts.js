// Shift kas: buka, kas masuk/keluar, rekap, tutup.
import { db, collection, doc, getDoc, getDocs, writeBatch, query, where, orderBy, limit } from '../core/firebase.js';
import { state } from '../core/state.js';
import { can, ownOnly } from '../core/permissions.js';
import { commitWrite, reconcile, outbox } from '../core/sync.js';
import { addAudit, addNotification, me } from './audit.js';
import { requireOnline } from './stock.js';
import { shiftRecap } from '../lib/calc.js';
import { newId } from '../lib/ids.js';
import { rupiah } from '../lib/format.js';

const shiftRef = (branchId, id) => doc(db, 'branches', branchId, 'shifts', id);
const pointerRef = uid => doc(db, 'openShifts', uid);

export async function currentShift() {
  const p = await getDoc(pointerRef(state.user.uid));
  if (!p.exists()) return null;
  const { branchId, shiftId } = p.data();
  const s = await getDoc(shiftRef(branchId, shiftId));
  return s.exists() ? { ...s.data(), id: shiftId, branchId } : null;
}

export async function openShift(opening, { force = false } = {}) {
  const existing = await getDoc(pointerRef(state.user.uid));
  if (existing.exists() && !(force && can('shifts', 'approve'))) {
    throw new Error('Shift sebelumnya belum ditutup. Tutup dulu di halaman Shift kas.');
  }
  const id = newId();
  const batch = writeBatch(db);
  batch.set(shiftRef(state.branchId, id), {
    cashierId: state.user.uid, cashierName: state.profile.name, branchId: state.branchId,
    opening, openedAt: Date.now(), status: 'open',
  });
  batch.set(pointerRef(state.user.uid), { shiftId: id, branchId: state.branchId });
  addAudit(batch, 'Buka shift', `Modal awal ${rupiah(opening)}`);
  return commitWrite(batch.commit());
}

export async function addCash(shift, { type, amount, note }) {
  const batch = writeBatch(db);
  const at = Date.now();
  batch.set(doc(db, 'branches', shift.branchId, 'cash', newId()), {
    shiftId: shift.id, cashierId: shift.cashierId, userId: me().uid, userName: me().name, type, amount, note, at,
  });
  if (type === 'expense') {
    batch.set(doc(db, 'branches', shift.branchId, 'expenses', newId()), {
      name: note, category: 'Operasional', amount, at, note: 'Dari kas shift', receipt: '',
      userId: me().uid, userName: me().name, source: 'shift', deletedAt: 0,
    });
    addNotification(batch, shift.branchId, 'expense', `Pengeluaran ${rupiah(amount)}`, note);
  }
  const label = { in: 'Kas masuk', out: 'Kas keluar', expense: 'Pengeluaran kas' }[type];
  addAudit(batch, label, `${rupiah(amount)}: ${note}`);
  return commitWrite(batch.commit());
}

export async function recap(shift) {
  const scope = ownOnly() ? [where('cashierId', '==', state.user.uid)] : [];
  const get = async name => (await getDocs(query(collection(db, 'branches', shift.branchId, name), where('shiftId', '==', shift.id), ...scope))).docs.map(d => d.data());
  const [txs, moves, refunds] = await Promise.all([get('transactions'), get('cash'), get('refunds')]);
  return { ...shiftRecap(shift, txs, moves, refunds), moves: moves.sort((a, b) => a.at - b.at) };
}

export async function closeShift(shift, actual, note) {
  requireOnline('Tutup shift');
  await reconcile();
  if (outbox().some(e => e.shiftId === shift.id)) throw new Error('Masih ada transaksi shift ini yang belum tersinkron.');
  const r = await recap(shift);
  const diff = actual - r.expected;
  const { moves, expected, ...numbers } = r;
  const batch = writeBatch(db);
  batch.update(shiftRef(shift.branchId, shift.id), {
    status: 'closed', closedAt: Date.now(), closedBy: me().name, actual, expected, diff, note, recap: numbers,
  });
  const p = await getDoc(pointerRef(shift.cashierId));
  if (p.exists() && p.data().shiftId === shift.id) batch.delete(pointerRef(shift.cashierId));
  addAudit(batch, 'Tutup shift', `${shift.cashierName}: seharusnya ${rupiah(expected)}, aktual ${rupiah(actual)}, selisih ${rupiah(diff)}`);
  addNotification(batch, shift.branchId, 'shift', `Shift ${shift.cashierName} ditutup`, `Selisih ${rupiah(diff)}`);
  await batch.commit();
  return { ...r, diff, actual };
}

export async function listShifts(branchId) {
  const col = collection(db, 'branches', branchId, 'shifts');
  const q = ownOnly() ? query(col, where('cashierId', '==', state.user.uid)) : query(col, orderBy('openedAt', 'desc'), limit(100));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ ...d.data(), id: d.id, branchId })).sort((a, b) => b.openedAt - a.openedAt);
}

export async function fetchShifts(branchIds, from, to) {
  const lists = await Promise.all(branchIds.map(async b => {
    const col = collection(db, 'branches', b, 'shifts');
    const q = ownOnly() ? query(col, where('cashierId', '==', state.user.uid))
      : query(col, where('openedAt', '>=', from), where('openedAt', '<=', to), orderBy('openedAt'));
    return (await getDocs(q)).docs.map(d => d.data()).filter(s => s.openedAt >= from && s.openedAt <= to);
  }));
  return lists.flat().sort((a, b) => a.openedAt - b.openedAt);
}
