import { isConfigured } from './config/firebase-config.js';
import { initFirebase } from './core/firebase.js';
import { applyTheme } from './core/theme.js';
import { initSync, reconcile } from './core/sync.js';
import { watchSession, start, end } from './core/session.js';
import { state, on } from './core/state.js';
import { startRouter, stopRouter, refresh, homePath, parseHash } from './core/router.js';
import { can, isSuper } from './core/permissions.js';
import { renderShell } from './ui/shell.js';
import { loading, errorState } from './ui/states.js';
import { toast } from './ui/toast.js';
import { showAuth } from './pages/login.js';
import { addLoginAudit } from './services/auth.js';
import { currentShift } from './services/shifts.js';
import { html, render, $ } from './lib/dom.js';
import { dateKey, fmtDateTime } from './lib/format.js';

const root = document.getElementById('app');
let shell = null;

function closeShell() {
  stopRouter();
  shell?.destroy();
  shell = null;
}

async function reminders() {
  try {
    if (can('shifts', 'view')) {
      const s = await currentShift();
      if (s && dateKey(s.openedAt) < dateKey()) toast(`Shift sejak ${fmtDateTime(s.openedAt)} belum ditutup.`, 'warn', 9000);
    }
    const days = state.settings.backupReminderDays;
    if (isSuper() && days > 0) {
      // Perangkat baru mulai dihitung dari hari pertama dipakai, bukan langsung ditegur.
      const last = Number(localStorage.getItem('pos.lastBackup'));
      const since = last || Number(localStorage.getItem('pos.firstUse')) || Date.now();
      localStorage.setItem('pos.firstUse', String(Number(localStorage.getItem('pos.firstUse')) || since));
      if (Date.now() - since > days * 86400000) {
        toast(last ? `Sudah lebih dari ${days} hari sejak backup terakhir di perangkat ini.` : 'Belum pernah backup di perangkat ini. Buka Pengaturan untuk membuat backup.', 'warn', 9000);
      }
    }
  } catch (e) { console.warn(e); }
}

function boot() {
  applyTheme();
  if (!isConfigured()) {
    render(root, html`<main class="auth"><div class="auth-card">
      <h1>SMART POS</h1>
      <p>Aplikasi belum dihubungkan ke Firebase.</p>
      <ol>
        <li>Buat proyek di Firebase Console, aktifkan Authentication (Email/Password) dan Firestore.</li>
        <li>Salin konfigurasi Web App ke <code>js/config/firebase-config.js</code>.</li>
        <li>Ganti email Super Admin di <code>firestore.rules</code>, lalu publish.</li>
        <li>Muat ulang halaman ini.</li>
      </ol>
      <p>Panduan lengkap ada di <code>README.md</code>.</p>
    </div></main>`);
    return;
  }
  initFirebase();
  initSync();
  watchSession({
    loading: () => { closeShell(); render(root, loading('Menyiapkan data toko')); },
    signedOut: reason => { closeShell(); showAuth(root, reason); },
    signedIn: () => {
      shell = renderShell(root);
      if (!parseHash().path) location.replace(`#/${homePath()}`);
      startRouter(shell.outlet, route => shell.setRoute(route));
      addLoginAudit();
      reconcile();
      reminders();
    },
    failed: err => {
      closeShell();
      render(root, html`<main class="auth"><div class="auth-card">${errorState(err)}
        <button type="button" class="btn" data-out>Keluar</button></div></main>`);
      $('[data-retry]', root).addEventListener('click', () => start());
      $('[data-out]', root).addEventListener('click', () => end());
    },
  });
  on('branch', refresh);
}

boot();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(e => console.warn('Service worker gagal', e));
}
