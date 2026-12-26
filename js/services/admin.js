// Karyawan, role, cabang, pengaturan toko.
import {
  db, auth, collection, doc, getDoc, getDocs, onSnapshot, writeBatch, query, orderBy, limit,
  createUserWithEmailAndPassword, sendPasswordResetEmail, withSecondaryApp, where,
} from '../core/firebase.js';
import { commitWrite } from '../core/sync.js';
import { addAudit, addNotification, clean, logAction } from './audit.js';
import { state } from '../core/state.js';
import { normalizeUsername, USERNAME_RE } from './auth.js';
import { requireOnline } from './stock.js';
import { newId } from '../lib/ids.js';

export const watchUsers = (cb, onError) => onSnapshot(collection(db, 'users'),
  snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, 'id'))), onError);

export async function fetchRoles() {
  const snap = await getDocs(collection(db, 'roles'));
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, 'id'));
}

async function checkUsername(username, ownUid) {
  const name = normalizeUsername(username);
  if (!USERNAME_RE.test(name)) return { error: 'Gunakan 3-30 huruf kecil, angka, titik, garis' };
  const snap = await getDoc(doc(db, 'usernames', name));
  if (snap.exists() && snap.data().uid !== ownUid) return { error: 'Username sudah dipakai' };
  return { name };
}

export async function createUser({ name, username, email, password, roleId, branchIds }) {
  requireOnline('Membuat akun');
  const u = await checkUsername(username);
  if (u.error) return { errors: { username: u.error } };
  const mail = email.trim().toLowerCase();
  await withSecondaryApp(async ({ auth: a2 }) => {
    const { user } = await createUserWithEmailAndPassword(a2, mail, password);
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', user.uid), { name, username: u.name, email: mail, roleId, branchIds, active: true, createdAt: Date.now() });
    batch.set(doc(db, 'usernames', u.name), { uid: user.uid, email: mail });
    addAudit(batch, 'Tambah karyawan', `${name} (${roleId})`);
    addNotification(batch, state.branchId, 'admin', `Akun baru: ${name}`);
    // Kalau profil gagal disimpan, akun login yang baru dibuat ikut dihapus.
    try { await batch.commit(); }
    catch (e) { await user.delete().catch(() => {}); throw e; }
  });
  return {};
}

export async function updateUser(user, { name, username, roleId, branchIds, active }) {
  requireOnline('Mengubah akun');
  const u = await checkUsername(username, user.id);
  if (u.error) return { errors: { username: u.error } };
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', user.id), { name, username: u.name, roleId, branchIds, active, updatedAt: Date.now() });
  if (u.name !== user.username) {
    if (user.username) batch.delete(doc(db, 'usernames', user.username));
    batch.set(doc(db, 'usernames', u.name), { uid: user.id, email: user.email });
  }
  const before = { name: user.name, role: user.roleId, cabang: user.branchIds, aktif: user.active };
  const after = { name, role: roleId, cabang: branchIds, aktif: active };
  addAudit(batch, user.roleId !== roleId ? 'Perubahan role' : 'Edit karyawan', name, before, after);
  if (user.roleId !== roleId) addNotification(batch, state.branchId, 'admin', `Role ${name} diubah`);
  await batch.commit();
  return {};
}

export function deleteUser(user) {
  requireOnline('Menghapus akun');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', user.id));
  if (user.username) batch.delete(doc(db, 'usernames', user.username));
  addAudit(batch, 'Hapus karyawan', user.name, { email: user.email, role: user.roleId }, null);
  addNotification(batch, state.branchId, 'admin', `Akun ${user.name} dihapus`);
  return batch.commit();
}

export async function sendReset(user) {
  await sendPasswordResetEmail(auth, user.email);
  await logAction('Reset password', user.email);
}

export async function loginHistory(uid) {
  const snap = await getDocs(query(collection(db, 'users', uid, 'logins'), orderBy('at', 'desc'), limit(30)));
  return snap.docs.map(d => d.data());
}

export function saveRole(id, data, before) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'roles', id || newId(10).toLowerCase()), clean(data));
  addAudit(batch, 'Perubahan permission', data.name, before && { level: before.level, permissions: before.permissions }, { level: data.level, permissions: data.permissions });
  addNotification(batch, state.branchId, 'admin', `Izin role ${data.name} diubah`);
  return commitWrite(batch.commit());
}

export async function removeRole(role) {
  requireOnline('Menghapus role');
  const used = await getDocs(query(collection(db, 'users'), where('roleId', '==', role.id), limit(1)));
  if (!used.empty) throw new Error('Role masih dipakai karyawan. Pindahkan dulu karyawannya.');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'roles', role.id));
  addAudit(batch, 'Perubahan permission', `Hapus role ${role.name}`, { level: role.level, permissions: role.permissions }, null);
  return batch.commit();
}

export function updateOwnName(name) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', state.user.uid), { name, updatedAt: Date.now() });
  addAudit(batch, 'Edit profil', name, { name: state.profile.name }, { name });
  return commitWrite(batch.commit());
}

export async function fetchAuditLogs(from, to) {
  const snap = await getDocs(query(collection(db, 'auditLogs'), where('at', '>=', from), where('at', '<=', to), orderBy('at', 'desc'), limit(1000)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export function saveBranch(data, existing) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'branches', existing?.id || newId(12)), clean(data));
  addAudit(batch, 'Perubahan konfigurasi', `${existing ? 'Edit' : 'Tambah'} cabang ${data.name}`, existing, data);
  return commitWrite(batch.commit());
}

export async function removeBranch(b) {
  requireOnline('Menghapus cabang');
  const tx = await getDocs(query(collection(db, 'branches', b.id, 'transactions'), limit(1)));
  const stock = await getDocs(collection(db, 'branches', b.id, 'stock'));
  if (!tx.empty || stock.docs.some(d => d.data().qty > 0)) {
    throw new Error('Cabang sudah punya transaksi atau stok. Nonaktifkan saja.');
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'branches', b.id));
  addAudit(batch, 'Perubahan konfigurasi', `Hapus cabang ${b.name}`, b, null);
  return batch.commit();
}

export function saveSettings(patch, before, label) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'settings', 'store'), clean(patch), { merge: true });
  const old = Object.fromEntries(Object.keys(patch).map(k => [k, before?.[k] ?? null]));
  addAudit(batch, 'Perubahan konfigurasi', label, old, patch);
  addNotification(batch, state.branchId, 'admin', `Pengaturan diubah: ${label}`);
  return commitWrite(batch.commit());
}
