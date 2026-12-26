// Sesi: profil, role, pengaturan, cabang dipantau langsung. Berakhir bila diam terlalu lama.
import { auth, db, onAuthStateChanged, signOut, collection, doc, onSnapshot, setDoc, serverTimestamp } from './firebase.js';
import { state, emit } from './state.js';
import { allBranches } from './permissions.js';
import { DEFAULT_SETTINGS } from '../config/app.js';
import { setTimezone } from '../lib/format.js';

const ACTIVE_KEY = 'pos.lastActive';
let unsubs = [];
let handlers = {};

export const track = unsub => unsubs.push(unsub);
export function touch() { localStorage.setItem(ACTIVE_KEY, String(Date.now())); }

const idleLimit = () => (Number(localStorage.getItem('pos.idleMin')) || DEFAULT_SETTINGS.sessionIdleMinutes) * 60000;
const idleExpired = () => {
  const last = Number(localStorage.getItem(ACTIVE_KEY));
  return last > 0 && Date.now() - last > idleLimit();
};

// firestore.rules menolak sesi yang lebih tua dari 30 hari.
const tooOld = () => Date.now() - Date.parse(state.user?.metadata?.lastSignInTime) > 30 * 86400000;
const TOO_OLD = 'Sudah 30 hari sejak login terakhir. Silakan login lagi.';

function stop() {
  unsubs.forEach(u => u());
  unsubs = [];
  Object.assign(state, { profile: null, role: null, settings: null, branches: [], branchId: null });
  emit('session-end');
}

export function setBranch(id) {
  state.branchId = id;
  localStorage.setItem('pos.branch', id);
  emit('branch', id);
}

function pickBranch() {
  const allowed = state.branches.filter(b => b.active !== false && (allBranches() || state.profile?.branchIds?.includes(b.id)));
  const saved = localStorage.getItem('pos.branch');
  const next = allowed.find(b => b.id === state.branchId) || allowed.find(b => b.id === saved) || allowed[0];
  state.branchId = next?.id || null;
}

// Janji selesai pada snapshot pertama, lalu tetap memperbarui state.
const watch = (ref, apply) => new Promise((resolve, reject) => {
  let first = true;
  track(onSnapshot(ref, snap => {
    const ok = apply(snap, first);
    if (ok === 'wait') return;
    if (first) { first = false; resolve(); }
    else emit('change', ref.path);
  }, reject));
});

async function load(user) {
  await watch(doc(db, 'users', user.uid), (snap, first) => {
    if (!snap.exists()) {
      if (snap.metadata.fromCache && navigator.onLine) return 'wait';
      end('Akun ini belum terdaftar di toko.');
      return true;
    }
    state.profile = { id: snap.id, ...snap.data() };
    if (!state.profile.active) end('Akun Anda dinonaktifkan.');
    if (!first && state.role && state.profile.roleId !== state.role.id) location.reload();
    return true;
  });
  if (!state.profile?.active) return false;
  await watch(doc(db, 'roles', state.profile.roleId), snap => {
    state.role = snap.exists() ? { id: snap.id, ...snap.data() } : { id: state.profile.roleId, permissions: {} };
    return true;
  });
  await watch(doc(db, 'settings', 'store'), snap => {
    const d = snap.data() || {};
    state.settings = { ...DEFAULT_SETTINGS, ...d };
    for (const k of ['tax', 'discount', 'loyalty', 'member', 'receipt', 'hours']) state.settings[k] = { ...DEFAULT_SETTINGS[k], ...(d[k] || {}) };
    localStorage.setItem('pos.idleMin', String(state.settings.sessionIdleMinutes));
    setTimezone(state.settings.timezone);
    return true;
  });
  await watch(collection(db, 'branches'), snap => {
    state.branches = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, 'id'));
    const prev = state.branchId;
    pickBranch();
    if (prev && prev !== state.branchId) emit('branch', state.branchId);
    return true;
  });
  return true;
}

let endReason = '';
export async function end(reason = '') {
  endReason = reason;
  localStorage.removeItem(ACTIVE_KEY);
  await signOut(auth);
}

async function recordLogin(user) {
  if (sessionStorage.getItem('pos.justLogged') !== '1') return;
  sessionStorage.removeItem('pos.justLogged');
  const at = Date.now();
  setDoc(doc(db, 'users', user.uid, 'logins', String(at)), { at, serverAt: serverTimestamp(), device: navigator.userAgent.slice(0, 160) })
    .catch(e => console.warn('Riwayat login gagal disimpan', e.code));
}

export function watchSession(h) {
  handlers = h;
  onAuthStateChanged(auth, async user => {
    stop();
    state.user = user;
    if (!user) {
      handlers.signedOut(endReason);
      endReason = '';
      return;
    }
    if (state.settingUp) return;
    await start(user);
  });

  let lastWrite = 0;
  const bump = () => {
    if (state.user && Date.now() - lastWrite > 10000 && !idleExpired()) { lastWrite = Date.now(); touch(); }
  };
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, bump, { passive: true }));
  setInterval(() => {
    if (!state.user) return;
    if (idleExpired()) end('Sesi berakhir karena tidak ada aktivitas. Silakan login lagi.');
    else if (navigator.onLine && tooOld()) end(TOO_OLD);
  }, 20000);
}

export async function start(user = auth.currentUser) {
  state.user = user;
  if (idleExpired()) return end('Sesi berakhir karena tidak ada aktivitas. Silakan login lagi.');
  if (navigator.onLine && tooOld()) return end(TOO_OLD);
  touch();
  try {
    handlers.loading();
    if (await load(user)) {
      recordLogin(user);
      handlers.signedIn();
    }
  } catch (err) {
    console.error(err);
    handlers.failed(err);
  }
}
