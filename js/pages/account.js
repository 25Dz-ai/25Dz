// Akun sendiri: profil, ganti password, riwayat login, keluar.
import { html, render, $ } from '../lib/dom.js';
import { state } from '../core/state.js';
import { myBranches } from '../core/permissions.js';
import { changePassword, logout } from '../services/auth.js';
import { updateOwnName, loginHistory } from '../services/admin.js';
import { outbox } from '../core/sync.js';
import { fmtDateTime, deviceLabel } from '../lib/format.js';
import { formModal } from '../ui/form.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { loading, empty, errorState } from '../ui/states.js';

export default async function account(root) {
  const p = state.profile;
  render(root, html`<section class="panel"><h2>Profil</h2>
      <dl class="info">
        <div><dt>Nama</dt><dd data-name>${p.name}</dd></div>
        <div><dt>Username</dt><dd>${p.username || '-'}</dd></div>
        <div><dt>Email</dt><dd>${p.email}</dd></div>
        <div><dt>Role</dt><dd>${state.role?.name || p.roleId}</dd></div>
        <div><dt>Cabang</dt><dd>${myBranches().map(b => b.name).join(', ') || '-'}</dd></div>
      </dl>
      <div class="form-actions">
        <button type="button" class="btn" data-rename>Ubah nama</button>
        <button type="button" class="btn" data-password>Ganti password</button>
        <button type="button" class="btn btn-danger" data-logout>Keluar</button>
      </div>
    </section>
    <section class="panel"><h2>Riwayat login</h2><div data-logins></div></section>`);

  $('[data-rename]', root).addEventListener('click', () => formModal({
    title: 'Ubah nama', size: 'sm',
    fields: [{ name: 'name', label: 'Nama lengkap', required: true, wide: true, maxlength: 60 }],
    values: { name: state.profile.name },
    onSubmit: async d => {
      await updateOwnName(d.name);
      $('dd[data-name]', root).textContent = d.name;
      toast('Nama diperbarui.');
    },
  }));

  $('[data-password]', root).addEventListener('click', () => formModal({
    title: 'Ganti password', size: 'sm',
    fields: [
      { name: 'old', label: 'Password lama', type: 'password', required: true, wide: true, autocomplete: 'current-password' },
      { name: 'password', label: 'Password baru', type: 'password', required: true, wide: true, minlength: 8 },
      { name: 'confirm', label: 'Ulangi password baru', type: 'password', required: true, wide: true },
    ],
    onSubmit: async d => {
      if (d.password !== d.confirm) return { errors: { confirm: 'Password tidak sama' } };
      try { await changePassword(d.old, d.password); }
      catch (e) {
        if (['auth/invalid-credential', 'auth/wrong-password'].includes(e.code)) return { errors: { old: 'Password lama salah' } };
        throw e;
      }
      toast('Password diganti.');
    },
  }));

  $('[data-logout]', root).addEventListener('click', async () => {
    const pending = outbox().length;
    const message = pending
      ? `${pending} transaksi belum tersinkron. Transaksi itu baru terkirim saat akun ini login lagi di perangkat ini.`
      : 'Anda perlu login lagi untuk memakai aplikasi.';
    if (await confirmDialog({ title: 'Keluar dari akun?', message, confirmText: 'Keluar', danger: pending > 0 })) await logout();
  });

  async function loadLogins() {
    const box = $('[data-logins]', root);
    render(box, loading());
    try {
      const items = await loginHistory(state.user.uid);
      render(box, items.length
        ? html`<ul class="rows">${items.map(x => html`<li><div><strong>${fmtDateTime(x.at)}</strong><small>${deviceLabel(x.device)}</small></div></li>`)}</ul>`
        : empty('Belum ada catatan login'));
    } catch (err) {
      render(box, errorState(err));
      $('[data-retry]', box).addEventListener('click', loadLogins);
    }
  }
  await loadLogins();
}
