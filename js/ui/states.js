// State memuat, kosong, dan galat yang dipakai semua halaman.
import { html } from '../lib/dom.js';
import { icon } from './icons.js';

export const loading = (label = 'Memuat data') =>
  html`<div class="state" role="status"><span class="spinner" aria-hidden="true"></span><p>${label}</p></div>`;

export const empty = (title, text = '', action = '') =>
  html`<div class="state"><p class="state-title">${title}</p>${text && html`<p>${text}</p>`}${action}</div>`;

const MESSAGES = {
  'permission-denied': 'Akses ditolak. Akun Anda tidak punya izin untuk ini.',
  unavailable: 'Server tidak bisa dihubungi. Periksa koneksi internet.',
  'deadline-exceeded': 'Server terlalu lama merespons. Coba lagi.',
  'resource-exhausted': 'Kuota harian Firebase habis. Coba lagi besok atau naikkan paket.',
  'failed-precondition': 'Data belum bisa dibaca karena indeks Firestore belum dibuat.',
  aborted: 'Data berubah saat diproses. Silakan ulangi.',
  'auth/invalid-credential': 'Email/username atau password salah.',
  'auth/wrong-password': 'Password lama salah.',
  'auth/user-not-found': 'Email/username atau password salah.',
  'auth/invalid-email': 'Format email tidak valid.',
  'auth/email-already-in-use': 'Email sudah dipakai akun lain.',
  'auth/weak-password': 'Password minimal 6 karakter.',
  'auth/too-many-requests': 'Terlalu banyak percobaan. Tunggu beberapa menit.',
  'auth/network-request-failed': 'Tidak ada koneksi internet.',
  'auth/user-disabled': 'Akun ini dinonaktifkan.',
  'auth/requires-recent-login': 'Silakan login ulang lalu coba lagi.',
  'auth/operation-not-allowed': 'Login email/password belum diaktifkan di Firebase Console.',
  'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'API key di firebase-config.js salah.',
  'not-found': 'Data tidak ditemukan. Mungkin sudah dihapus.',
  unauthenticated: 'Sesi berakhir. Silakan login lagi.',
};

export function errorText(err) {
  if (MESSAGES[err?.code]) return MESSAGES[err.code];
  // Pesan bawaan browser berbahasa Inggris diganti; pesan dari aplikasi sendiri dipakai apa adanya.
  if (/dynamically imported module|module script failed/i.test(err?.message || '')) return 'Halaman gagal dimuat. Periksa koneksi internet.';
  if (err instanceof TypeError || err instanceof ReferenceError) return 'Terjadi kesalahan di aplikasi. Muat ulang halaman.';
  if (typeof err?.code === 'string') return `Terjadi kesalahan (kode ${err.code}).`;
  return err?.message || 'Terjadi kesalahan';
}

export function errorState(err) {
  const link = String(err?.message || '').match(/https:\/\/console\.firebase\.google\.com\S+/)?.[0];
  return html`<div class="state state-error" role="alert">
    ${icon('alert', 28)}
    <p class="state-title">${errorText(err)}</p>
    ${link && html`<p>Buka tautan ini sekali untuk membuat indeks, tunggu beberapa menit, lalu muat ulang.</p>
      <a class="btn" href="${link}" target="_blank" rel="noopener">Buat indeks</a>`}
    <button class="btn" type="button" data-retry>Coba lagi</button>
  </div>`;
}
