import {
  auth, db, doc, getDoc, getDocFromServer, setPersistence, indexedDBLocalPersistence, browserSessionPersistence,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, updatePassword,
  reauthenticateWithCredential, EmailAuthProvider, writeBatch, serverTimestamp, withSecondaryApp,
} from '../core/firebase.js';
import { state } from '../core/state.js';
import { touch, start, end } from '../core/session.js';
import { outbox } from '../core/sync.js';
import { logAction } from './audit.js';
import { DEFAULT_ROLES, DEFAULT_SETTINGS } from '../config/app.js';

export const normalizeUsername = u => String(u || '').trim().toLowerCase();
export const USERNAME_RE = /^[a-z0-9._-]{3,30}$/;

export async function resolveEmail(identifier, database = db) {
  const id = String(identifier).trim();
  if (id.includes('@')) return id.toLowerCase();
  const name = normalizeUsername(id);
  const snap = USERNAME_RE.test(name) ? await getDoc(doc(database, 'usernames', name)) : null;
  if (!snap?.exists()) throw Object.assign(new Error('Email/username atau password salah.'), { code: 'auth/invalid-credential' });
  return snap.data().email;
}

export async function login(identifier, password, remember) {
  const email = await resolveEmail(identifier);
  await setPersistence(auth, remember ? indexedDBLocalPersistence : browserSessionPersistence);
  touch();
  sessionStorage.setItem('pos.justLogged', '1');
  localStorage.setItem('pos.logAudit', '1');
  try { await signInWithEmailAndPassword(auth, email, password); }
  catch (e) { sessionStorage.removeItem('pos.justLogged'); localStorage.removeItem('pos.logAudit'); throw e; }
}

export async function logout() {
  const pending = outbox().length;
  if (state.profile) {
    const write = logAction('Logout', pending ? `${pending} transaksi belum tersinkron` : '').catch(() => {});
    await Promise.race([write, new Promise(r => setTimeout(r, 1500))]);
  }
  await end();
}

export const forgotPassword = async identifier => sendPasswordResetEmail(auth, await resolveEmail(identifier));

export async function changePassword(oldPassword, newPassword) {
  const user = auth.currentUser;
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, oldPassword));
  await updatePassword(user, newPassword);
  await logAction('Ganti password', user.email);
}

export async function needsSetup() {
  const snap = await getDocFromServer(doc(db, 'meta', 'setup'));
  return !snap.exists();
}

// Super Admin pertama. Email harus sama dengan yang tertulis di firestore.rules.
export async function setupStore({ storeName, name, username, email, password }) {
  state.settingUp = true;
  try {
    let cred;
    try { cred = await createUserWithEmailAndPassword(auth, email.trim(), password); }
    catch (e) {
      if (e.code !== 'auth/email-already-in-use') throw e;
      cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    }
    const uid = cred.user.uid;
    const uname = normalizeUsername(username);
    const batch = writeBatch(db);
    batch.set(doc(db, 'meta', 'setup'), { uid, createdAt: serverTimestamp() });
    batch.set(doc(db, 'users', uid), {
      name, username: uname, email: cred.user.email, roleId: 'superadmin', branchIds: ['pusat'], active: true, createdAt: Date.now(),
    });
    batch.set(doc(db, 'usernames', uname), { uid, email: cred.user.email });
    for (const [id, role] of Object.entries(DEFAULT_ROLES)) batch.set(doc(db, 'roles', id), role);
    batch.set(doc(db, 'settings', 'store'), { ...DEFAULT_SETTINGS, name: storeName });
    batch.set(doc(db, 'branches', 'pusat'), { name: 'Pusat', code: 'PST', address: '', phone: '', active: true });
    try { await batch.commit(); }
    catch (e) {
      if (e.code === 'permission-denied') {
        throw new Error('Ditolak server. Pastikan firestore.rules sudah di-publish dan email di fungsi bootstrap() sama dengan email ini.');
      }
      throw e;
    }
    sessionStorage.setItem('pos.justLogged', '1');
  } finally { state.settingUp = false; }
  await start();
}

// Otorisasi atasan di perangkat kasir: aksi ditulis memakai akun atasan, jadi server yang memeriksa izinnya.
export async function withSupervisor({ identifier, password }, action) {
  return withSecondaryApp(async ({ auth: auth2, db: db2 }) => {
    const email = await resolveEmail(identifier);
    const { user } = await signInWithEmailAndPassword(auth2, email, password);
    const profile = (await getDoc(doc(db2, 'users', user.uid))).data();
    if (!profile?.active) throw new Error('Akun atasan tidak aktif.');
    const role = (await getDoc(doc(db2, 'roles', profile.roleId))).data();
    if (profile.roleId !== 'superadmin' && !role?.permissions?.transactions?.approve) {
      throw new Error('Akun ini tidak punya izin menyetujui transaksi.');
    }
    return action({ db: db2, uid: user.uid, name: profile.name });
  });
}

export function addLoginAudit() {
  if (localStorage.getItem('pos.logAudit') !== '1') return;
  localStorage.removeItem('pos.logAudit');
  logAction('Login', state.profile?.email).catch(e => console.warn('Audit login gagal', e.code));
}
