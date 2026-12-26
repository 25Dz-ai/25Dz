// Backup JSON seluruh data dan pemulihannya (khusus Super Admin).
import { db, collection, doc, getDocs, writeBatch, Timestamp } from '../core/firebase.js';
import { logAction } from './audit.js';
import { requireOnline } from './stock.js';
import { chunkEntries } from '../lib/chunk.js';

const GLOBAL = ['meta', 'users', 'usernames', 'roles', 'settings', 'categories', 'products', 'productCosts', 'customers', 'suppliers', 'auditLogs', 'openShifts'];
const PER_BRANCH = ['stock', 'transactions', 'refunds', 'movements', 'counters', 'held', 'shifts', 'cash', 'expenses', 'purchaseOrders', 'notifications'];

const encode = v => {
  if (v instanceof Timestamp) return { __ts: v.toMillis() };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return v;
};
const decode = v => {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') {
    if (typeof v.__ts === 'number') return Timestamp.fromMillis(v.__ts);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
  }
  return v;
};

export async function exportBackup(onProgress = () => {}) {
  requireOnline('Backup');
  const data = {};
  const take = async (path) => {
    onProgress(path);
    const snap = await getDocs(collection(db, path));
    snap.docs.forEach(d => { data[`${path}/${d.id}`] = encode(d.data()); });
    return snap;
  };
  for (const name of GLOBAL) await take(name);
  const branches = await take('branches');
  for (const b of branches.docs) for (const sub of PER_BRANCH) await take(`branches/${b.id}/${sub}`);
  await logAction('Backup data', `${Object.keys(data).length} dokumen`);
  localStorage.setItem('pos.lastBackup', String(Date.now()));
  return { app: 'SMART POS', version: 1, exportedAt: new Date().toISOString(), data };
}

export function readBackup(text) {
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('File bukan JSON yang valid.'); }
  if (json?.app !== 'SMART POS' || !json.data) throw new Error('File ini bukan backup SMART POS.');
  // Audit log dan penanda setup tidak ditimpa.
  const entries = Object.entries(json.data).filter(([p]) => !p.startsWith('auditLogs/') && !p.startsWith('meta/'));
  return { entries, exportedAt: json.exportedAt };
}

export async function restoreBackup(entries, onProgress = () => {}) {
  requireOnline('Pemulihan');
  let done = 0;
  for (const group of chunkEntries(entries)) {
    const batch = writeBatch(db);
    for (const [path, value] of group) batch.set(doc(db, path), decode(value));
    await batch.commit();
    done += group.length;
    onProgress(done, entries.length);
  }
  await logAction('Pulihkan backup', `${entries.length} dokumen`);
}
