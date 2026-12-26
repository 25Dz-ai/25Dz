// Role dan izin. Hanya Super Admin yang bisa mengubah; yang lain hanya melihat.
import { html, render, $, delegate, raw } from '../lib/dom.js';
import { state } from '../core/state.js';
import { isSuper } from '../core/permissions.js';
import { fetchRoles, saveRole, removeRole } from '../services/admin.js';
import { ACTIONS, MODULES, MODULE_ACTIONS, DEFAULT_ROLES } from '../config/app.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { loading, errorText, errorState } from '../ui/states.js';
import { icon } from '../ui/icons.js';

const BUILTIN = new Set(Object.keys(DEFAULT_ROLES));
const actionLabel = Object.fromEntries(ACTIONS);
const blank = () => ({ id: '', name: '', level: 10, allBranches: false, ownOnly: false, permissions: {} });

export default async function roles(root) {
  const editable = isSuper();
  let list = [], selected = '';
  render(root, loading());

  async function load(keep) {
    try { list = await fetchRoles(); }
    catch (err) {
      render(root, errorState(err));
      $('[data-retry]', root).addEventListener('click', () => load(keep));
      return;
    }
    selected = list.some(r => r.id === keep) ? keep : (list.find(r => r.id !== 'superadmin') || list[0])?.id;
    draw(list.find(r => r.id === selected));
  }

  function draw(role) {
    const locked = !editable || role.id === 'superadmin';
    const has = (m, a) => role.id === 'superadmin' || role.permissions?.[m]?.[a] === true;
    render(root, html`
      <div class="role-list" role="group" aria-label="Pilih role">
        ${list.map(r => html`<button type="button" class="chip" data-role="${r.id}" aria-pressed="${String(r.id === role.id)}">${r.name}</button>`)}
        ${editable && html`<button type="button" class="btn" data-newrole>${icon('plus', 18)}Role baru</button>`}
      </div>
      <form class="panel" data-form novalidate>
        ${role.id === 'superadmin' && html`<p class="notice">Super Admin selalu punya semua izin dan tidak bisa diubah.</p>`}
        ${!editable && html`<p class="notice">Hanya Super Admin yang bisa mengubah role.</p>`}
        <p class="form-error" role="alert" hidden></p>
        <div class="form-grid">
          <label class="field"><span>Nama role</span><input name="name" maxlength="40" value="${role.name}" ${locked && raw('disabled')}></label>
          <label class="field"><span>Level (1 sampai 99)</span><input name="level" type="number" min="1" max="99" value="${role.level}" ${locked && raw('disabled')}><small>Seseorang hanya bisa mengelola akun dengan level di bawahnya.</small></label>
          <label class="check"><input type="checkbox" name="allBranches" ${role.allBranches && raw('checked')} ${locked && raw('disabled')}> Bisa membuka semua cabang</label>
          <label class="check"><input type="checkbox" name="ownOnly" ${role.ownOnly && raw('checked')} ${locked && raw('disabled')}> Hanya melihat transaksi dan shift sendiri</label>
        </div>
        <h2 class="form-heading">Izin</h2>
        ${!locked && html`<p class="muted">Izin "Lihat" ikut dicentang bila dibutuhkan. Kasir dan Shift kas juga butuh Lihat Transaksi.</p>`}
        <div class="matrix">
          <div class="matrix-head" aria-hidden="true"><span>Modul</span>${ACTIONS.map(([, l]) => html`<span>${l}</span>`)}</div>
          ${Object.entries(MODULES).map(([m, label]) => html`<div class="matrix-row">
            <span class="matrix-name">${label}</span>
            ${ACTIONS.map(([a]) => (MODULE_ACTIONS[m].includes(a)
              ? html`<label class="matrix-cell"><input type="checkbox" data-m="${m}" data-a="${a}" aria-label="${actionLabel[a]} ${label}" ${has(m, a) && raw('checked')} ${locked && raw('disabled')}><span>${actionLabel[a]}</span></label>`
              : html`<span class="matrix-cell matrix-empty"></span>`))}
          </div>`)}
        </div>
        ${!locked && html`<div class="form-actions">
          <button type="submit" class="btn btn-primary">Simpan izin</button>
          ${role.id && !BUILTIN.has(role.id) && html`<button type="button" class="btn btn-danger" data-remove>Hapus role</button>`}
        </div>`}
      </form>`);

    // Izin yang tidak bisa jalan tanpa izin lain dicentang otomatis (server memeriksanya juga).
    const box = (m, a) => $('[data-form]', root).querySelector(`[data-m="${m}"][data-a="${a}"]`);
    const requireViews = e => {
      if (locked) return;
      // Menghapus "Lihat" berarti mematikan modulnya, jadi aksi lain ikut dihapus.
      const off = e?.target;
      if (off?.dataset.a === 'view' && !off.checked) MODULE_ACTIONS[off.dataset.m].forEach(a => { if (a !== 'view' && box(off.dataset.m, a)) box(off.dataset.m, a).checked = false; });
      for (const m of Object.keys(MODULES)) {
        const view = box(m, 'view');
        if (view && MODULE_ACTIONS[m].some(a => a !== 'view' && box(m, a)?.checked)) view.checked = true;
      }
      if (box('pos', 'create').checked || box('shifts', 'view').checked) box('transactions', 'view').checked = true;
    };
    $('[data-form]', root).addEventListener('change', requireViews);

    $('[data-form]', root).addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.target;
      const box = $('.form-error', form);
      const fail = msg => { box.textContent = msg; box.hidden = false; box.scrollIntoView({ block: 'nearest' }); };
      box.hidden = true;
      const name = form.elements.name.value.trim();
      const level = Number(form.elements.level.value);
      if (!name) return fail('Nama role wajib diisi.');
      if (!Number.isInteger(level) || level < 1 || level > 99) return fail('Level harus angka bulat 1 sampai 99.');
      if (list.some(r => r.id !== role.id && r.name.toLowerCase() === name.toLowerCase())) return fail('Nama role sudah dipakai.');
      requireViews();
      const permissions = Object.fromEntries(Object.keys(MODULES).map(m => [m,
        Object.fromEntries(ACTIONS.map(([a]) => [a, !!form.querySelector(`[data-m="${m}"][data-a="${a}"]`)?.checked]))]));
      if (role.id && !(await confirmDialog({ title: 'Simpan perubahan izin?', message: `Berlaku langsung untuk semua karyawan dengan role ${name}.` }))) return;
      const btn = $('[type="submit"]', form);
      btn.disabled = true;
      try {
        await saveRole(role.id, { name, level, allBranches: form.elements.allBranches.checked, ownOnly: form.elements.ownOnly.checked, permissions }, role.id ? role : null);
        toast('Izin role disimpan.');
        await load(role.id);
      } catch (err) { fail(errorText(err)); btn.disabled = false; }
    });
    $('[data-remove]', root)?.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: `Hapus role ${role.name}?`, message: 'Tindakan ini tidak bisa dibatalkan.', danger: true, confirmText: 'Hapus' }))) return;
      try { await removeRole(role); toast('Role dihapus.'); await load(); }
      catch (err) { toast(errorText(err), 'error'); }
    });
  }

  delegate(root, 'click', '[data-role]', (e, t) => { selected = t.dataset.role; draw(list.find(r => r.id === selected)); });
  delegate(root, 'click', '[data-newrole]', () => { draw(blank()); $('[name="name"]', root).focus(); });
  await load(state.role?.id);
}
