// Status online dan antrean penjualan yang belum dikonfirmasi server.
import { db, doc, getDocFromServer, waitForPendingWrites } from './firebase.js';
import { state, emit } from './state.js';

const KEY = 'pos.outbox';

export const outbox = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
};
const save = list => {
  localStorage.setItem(KEY, JSON.stringify(list));
  emit('sync', list);
};

export function addToOutbox(entry) {
  save([...outbox().filter(e => e.txId !== entry.txId), { status: 'pending', ...entry }]);
}
export function markFailed(txId, message) {
  save(outbox().map(e => (e.txId === txId ? { ...e, status: 'failed', error: message } : e)));
}
export function removeFromOutbox(txId) {
  save(outbox().filter(e => e.txId !== txId));
}

// Antrean disimpan per perangkat, tetapi Firestore mengirim tulisan tiap akun hanya saat akun itu login.
export const isMine = entry => !entry.sale?.cashierId || entry.sale.cashierId === state.user?.uid;

export const onServer = async entry => (await getDocFromServer(doc(db, 'branches', entry.branchId, 'transactions', entry.txId))).exists();

let running = false;
// Sebuah penjualan baru dianggap tersinkron setelah dokumennya terbaca dari server.
export async function reconcile() {
  if (running || !navigator.onLine || !state.user) return;
  const list = outbox().filter(isMine);
  if (!list.length) return;
  running = true;
  try {
    // Kalau antrean tulis belum habis (sinyal lambat), transaksi tetap menunggu, bukan gagal.
    const flushed = await Promise.race([
      waitForPendingWrites(db).then(() => true),
      new Promise(r => setTimeout(() => r(false), 15000)),
    ]);
    for (const e of list) {
      try {
        if (await onServer(e)) removeFromOutbox(e.txId);
        else if (flushed) markFailed(e.txId, e.error || 'Server belum menerima transaksi ini');
      } catch (err) {
        if (err.code !== 'unavailable') markFailed(e.txId, err.code || err.message);
      }
    }
  } finally { running = false; }
}

export function initSync() {
  const set = () => {
    state.online = navigator.onLine;
    emit('online', state.online);
    if (state.online) reconcile();
  };
  window.addEventListener('online', set);
  window.addEventListener('offline', set);
  setInterval(reconcile, 60000);
}

// Tunggu commit sebentar; kalau server belum menjawab, anggap masuk antrean.
export async function commitWrite(promise, onLateError) {
  const late = err => { console.error(err); onLateError?.(err); };
  if (!navigator.onLine) { promise.catch(late); return { queued: true }; }
  let timer;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => { promise.catch(late); resolve({ queued: true }); }, 8000);
  });
  try {
    return await Promise.race([promise.then(() => ({ queued: false })), timeout]);
  } finally { clearTimeout(timer); }
}
