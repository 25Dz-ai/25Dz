// Audit log dan notifikasi ditulis dalam batch/transaksi yang sama dengan aksinya.
import { db, collection, doc, writeBatch, serverTimestamp } from '../core/firebase.js';
import { state } from '../core/state.js';
import { commitWrite } from '../core/sync.js';

// Firestore menolak undefined.
export const clean = v => {
  if (Array.isArray(v)) return v.map(clean);
  if (v && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, clean(x)]));
  }
  return v === undefined ? null : v;
};

// Gambar tidak perlu disalin ke log.
const trim = v => (v ? JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'string' && x.startsWith('data:') ? '(gambar)' : x))) : null);

export const me = () => ({ db, uid: state.user.uid, name: state.profile?.name || state.user.email });

export function addAudit(writer, action, detail, before = null, after = null, actor = me()) {
  writer.set(doc(collection(actor.db, 'auditLogs')), {
    userId: actor.uid, userName: actor.name, action, detail: String(detail || ''),
    before: trim(before), after: trim(after), branchId: state.branchId || '',
    at: Date.now(), serverAt: serverTimestamp(), device: navigator.userAgent.slice(0, 160),
  });
}

export function addNotification(writer, branchId, type, title, body = '', actor = me()) {
  writer.set(doc(collection(actor.db, 'branches', branchId, 'notifications')), {
    type, title, body, at: Date.now(), by: actor.uid, byName: actor.name, readBy: [],
  });
}

export function logAction(action, detail, before, after) {
  const batch = writeBatch(db);
  addAudit(batch, action, detail, before, after);
  return commitWrite(batch.commit());
}
