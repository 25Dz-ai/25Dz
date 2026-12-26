// Karyawan: akun login, role, cabang, status aktif, riwayat login.
import { html, render, $, delegate } from '../lib/dom.js';
import { state } from '../core/state.js';
import { can, isSuper, roleLevel, allBranches, myBranches } from '../core/permissions.js';
import { refresh } from '../core/router.js';
import { watchUsers, fetchRoles, createUser, updateUser, deleteUser, sendReset, loginHistory } from '../services/admin.js';
import { USERNAME_RE } from '../services/auth.js';
import { fmtDateTime, deviceLabel } from '../lib/format.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { formModal } from '../ui/form.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { loading, errorText, errorState, empty } from '../ui/states.js';
import { icon } from '../ui/icons.js';

export default async function users(root) {
  render(root, html`<div class="page-head">
      ${can('users', 'create') && html`<button type="button" class="btn btn-primary" data-new>${icon('plus', 18)}Tambah karyawan</button>`}
    </div><div data-host></div>`);
  const host = $('[data-host]', root);
  render(host, loading());
  const roles = await fetchRoles();
  let list = [], table = null;

  const roleName = id => roles.find(r => r.id === id)?.name || id;
  const levelOf = id => (id === 'superadmin' ? 100 : roles.find(r => r.id === id)?.level || 0);
  const branchNames = u => (u.branchIds || []).map(id => state.branches.find(b => b.id === id)?.name || id).join(', ') || '-';
  const assignable = () => (isSuper() ? roles : roles.filter(r => r.id !== 'superadmin' && r.level < roleLevel()));
  // Server juga menolak: diri sendiri, level setara atau lebih tinggi, dan cabang di luar jangkauan.
  const manageable = u => u.id !== state.user.uid
    && (isSuper() || (u.roleId !== 'superadmin' && levelOf(u.roleId) < roleLevel()
      && (allBranches() || (u.branchIds || []).every(b => state.profile.branchIds.includes(b)))));

  function form(u) {
    formModal({
      title: u ? `Ubah ${u.name}` : 'Karyawan baru',
      fields: [
        { name: 'name', label: 'Nama lengkap', required: true, maxlength: 60 },
        { name: 'username', label: 'Username', required: true, pattern: USERNAME_RE, patternText: 'Gunakan 3-30 huruf kecil, angka, titik, garis', autocomplete: 'off' },
        { name: 'email', label: 'Email', type: 'email', required: !u, disabled: !!u, help: u ? 'Email login tidak bisa diganti dari sini.' : '' },
        ...(u ? [] : [{ name: 'password', label: 'Password awal', type: 'password', required: true, minlength: 8, help: 'Minimal 8 karakter. Minta karyawan menggantinya.' }]),
        { name: 'roleId', label: 'Role', type: 'select', options: assignable().map(r => [r.id, r.name]) },
        { name: 'branchIds', label: 'Cabang tempat bertugas', type: 'checks', required: true, wide: true, options: myBranches().map(b => [b.id, b.name]) },
        ...(u ? [{ name: 'active', label: 'Akun aktif (bisa login)', type: 'checkbox' }] : []),
      ],
      values: u || { roleId: assignable().find(r => r.id === 'cashier')?.id || assignable()[0]?.id, branchIds: [state.branchId] },
      onSubmit: async d => {
        const username = d.username.toLowerCase();
        const res = u ? await updateUser(u, { ...d, username }) : await createUser({ ...d, username });
        if (res.errors) return res;
        toast(u ? 'Akun diperbarui.' : 'Akun dibuat.');
      },
    });
  }

  async function history(u) {
    openModal({
      title: `Riwayat login ${u.name}`,
      body: html`<div data-logins></div>`,
      footer: html`<button type="button" class="btn" data-close>Tutup</button>`,
      onMount: async el => {
        const box = $('[data-logins]', el);
        render(box, loading());
        try {
          const items = await loginHistory(u.id);
          render(box, items.length ? html`<ul class="rows">${items.map(x => html`<li><div><strong>${fmtDateTime(x.at)}</strong><small>${deviceLabel(x.device)}</small></div></li>`)}</ul>` : empty('Belum pernah login'));
        } catch (err) { render(box, html`<p class="text-danger">${errorText(err)}</p>`); }
      },
    });
  }

  async function onAction(act, u) {
    if (act === 'history') return history(u);
    if (act === 'edit') return form(u);
    if (act === 'reset') {
      if (!(await confirmDialog({ title: 'Kirim tautan reset password?', message: `Tautan dikirim ke ${u.email}.` }))) return;
      try { await sendReset(u); toast('Tautan reset dikirim.'); }
      catch (e) { toast(errorText(e), 'error'); }
      return;
    }
    if (!(await confirmDialog({ title: `Hapus akun ${u.name}?`, message: `${u.name} tidak bisa login lagi. Data login di Firebase Authentication tetap ada; hapus juga di Firebase Console bila email itu akan dipakai lagi.`, danger: true, confirmText: 'Hapus akun' }))) return;
    try { await deleteUser(u); toast('Akun dihapus.'); }
    catch (e) { toast(errorText(e), 'error'); }
  }

  function build() {
    table = dataTable(host, {
      rows: list,
      searchKeys: ['name', 'username', 'email'], searchPlaceholder: 'Cari nama, username, atau email',
      filters: [
        { key: 'roleId', label: 'Role', options: roles.map(r => [r.id, r.name]) },
        { key: 'active', label: 'Status', options: [['true', 'Aktif'], ['false', 'Nonaktif']] },
      ],
      columns: [
        { key: 'name', label: 'Nama' },
        { key: 'username', label: 'Username' },
        { key: 'email', label: 'Email' },
        { key: 'roleId', label: 'Role', render: u => roleName(u.roleId), sortValue: u => roleName(u.roleId) },
        { key: 'branchIds', label: 'Cabang', render: branchNames, sortValue: branchNames },
        { key: 'active', label: 'Status', render: u => html`<span class="status ${u.active ? 'status-paid' : 'status-cancelled'}">${u.active ? 'Aktif' : 'Nonaktif'}</span>` },
      ],
      emptyTitle: 'Belum ada karyawan',
      rowActions: u => html`${actionBtn('history', 'clock', 'Riwayat login')}
        ${can('users', 'edit') && manageable(u) && html`${actionBtn('edit', 'edit', 'Ubah')}${actionBtn('reset', 'key', 'Reset password')}`}
        ${can('users', 'delete') && manageable(u) && actionBtn('delete', 'trash', 'Hapus akun')}`,
      onAction,
    });
  }

  delegate(root, 'click', '[data-new]', () => form(null));
  return watchUsers(l => {
    list = l;
    if (table) table.setRows(list); else build();
  }, err => {
    render(host, errorState(err));
    $('[data-retry]', host).addEventListener('click', refresh);
  });
}
