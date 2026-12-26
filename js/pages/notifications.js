// Pusat notifikasi cabang aktif.
import { html, render, $, delegate } from '../lib/dom.js';
import { state, branch } from '../core/state.js';
import { can } from '../core/permissions.js';
import { refresh } from '../core/router.js';
import { watchNotifications, markRead, isUnread, TYPE_LABELS } from '../services/notify.js';
import { fmtDateTime } from '../lib/format.js';
import { loading, empty, errorState, errorText } from '../ui/states.js';
import { toast } from '../ui/toast.js';

const LINKS = {
  low: 'inventory', out: 'inventory', sale: 'transactions', cancel: 'transactions', refund: 'transactions',
  shift: 'shifts', price: 'products', admin: 'audit', expense: 'expenses',
};

export default async function notifications(root) {
  let list = [], type = '';
  render(root, html`<p class="muted">Cabang: ${branch()?.name}</p>
    <div class="page-head">
      <select aria-label="Jenis notifikasi" data-type><option value="">Semua jenis</option>${Object.entries(TYPE_LABELS).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select>
      <button type="button" class="btn" data-all disabled>Tandai semua dibaca</button>
    </div>
    <div data-host></div>`);
  const host = $('[data-host]', root);
  render(host, loading());

  function draw() {
    const shown = list.filter(n => !type || n.type === type);
    $('[data-all]', root).disabled = !list.some(isUnread);
    render(host, shown.length ? html`<ul class="notifs">${shown.map(n => html`<li class="notif ${isUnread(n) && 'unread'}">
        <div>
          <p><span class="status">${TYPE_LABELS[n.type]}</span> ${isUnread(n) && html`<span class="sr-only">Belum dibaca</span>`}<strong>${n.title}</strong></p>
          ${n.body && html`<p>${n.body}</p>`}
          <small>${fmtDateTime(n.at)}, ${n.byName}</small>
        </div>
        <div class="row-actions">
          ${LINKS[n.type] && can(LINKS[n.type], 'view') && html`<a class="btn btn-sm" href="#/${LINKS[n.type]}" data-open="${n.id}">Buka</a>`}
          ${isUnread(n) && html`<button type="button" class="btn btn-sm" data-read="${n.id}">Tandai dibaca</button>`}
        </div>
      </li>`)}</ul>` : empty('Belum ada notifikasi', 'Stok menipis, transaksi, dan perubahan penting muncul di sini.'));
  }

  const read = ids => markRead(state.branchId, ids).catch(e => toast(errorText(e), 'error'));
  $('[data-type]', root).addEventListener('change', e => { type = e.target.value; draw(); });
  $('[data-all]', root).addEventListener('click', () => read(list.filter(isUnread).map(n => n.id)));
  delegate(host, 'click', '[data-read]', (e, t) => read([t.dataset.read]));
  delegate(host, 'click', '[data-open]', (e, t) => read(list.filter(n => n.id === t.dataset.open && isUnread(n)).map(n => n.id)));

  return watchNotifications(state.branchId, l => { list = l; draw(); }, err => {
    render(host, errorState(err));
    $('[data-retry]', host).addEventListener('click', refresh);
  });
}
