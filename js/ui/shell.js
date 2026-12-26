// Kerangka aplikasi: sidebar, bar atas, status sinkron, notifikasi.
import { html, render, $, $$, delegate, raw } from '../lib/dom.js';
import { state, on, branch } from '../core/state.js';
import { myBranches } from '../core/permissions.js';
import { ROUTES, allowed } from '../core/router.js';
import { setBranch } from '../core/session.js';
import { toggleTheme, currentTheme } from '../core/theme.js';
import { outbox, reconcile, addToOutbox, removeFromOutbox, onServer, isMine } from '../core/sync.js';
import { sendSaleBatch } from '../services/sales.js';
import { fetchStock } from '../services/stock.js';
import { watchNotifications, isUnread } from '../services/notify.js';
import { APP_NAME } from '../config/app.js';
import { icon } from './icons.js';
import { openModal, confirmDialog } from './modal.js';
import { toast } from './toast.js';
import { empty, errorText } from './states.js';
import { rupiah, fmtDateTime } from '../lib/format.js';

export function renderShell(root) {
  const nav = () => html`<ul>${ROUTES.filter(r => !r.hidden && allowed(r)).map(r =>
    html`<li><a href="#/${r.path}" data-route="${r.path}">${icon(r.icon)}<span>${r.label}</span></a></li>`)}</ul>`;

  render(root, html`
    <button type="button" class="skip-link" data-skip>Lompat ke isi halaman</button>
    <div class="app">
      <nav class="sidebar" id="sidebar" aria-label="Menu utama">
        <div class="brand"><strong>${APP_NAME}</strong><span data-store>${state.settings.name}</span></div>
        <div data-nav>${nav()}</div>
        <div class="side-foot">
          <div data-branch></div>
          <button type="button" class="btn" data-theme-toggle></button>
        </div>
      </nav>
      <div class="scrim" data-scrim></div>
      <div class="main">
        <header class="topbar">
          <button type="button" class="btn-icon menu-btn" data-menu aria-label="Buka menu" aria-controls="sidebar" aria-expanded="false">${icon('menu')}</button>
          <h1 id="page-title"></h1>
          <div class="topbar-actions">
            <div data-branch></div>
            <button type="button" class="net" data-net></button>
            <button type="button" class="btn-icon" data-theme-toggle></button>
            <a class="btn-icon bell" href="#/notifications" data-bell></a>
            <a class="btn-icon" href="#/account" aria-label="Akun saya" title="Akun saya">${icon('user')}</a>
          </div>
        </header>
        <main id="view" tabindex="-1"></main>
      </div>
    </div>`);

  const app = $('.app', root);
  const menuBtn = $('[data-menu]', root);
  const setMenu = open => {
    app.classList.toggle('nav-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    if (open) $('#sidebar a', root)?.focus();
  };
  menuBtn.addEventListener('click', () => setMenu(!app.classList.contains('nav-open')));
  $('[data-scrim]', root).addEventListener('click', () => setMenu(false));
  delegate($('#sidebar', root), 'click', 'a', () => setMenu(false));
  const onKey = e => { if (e.key === 'Escape' && app.classList.contains('nav-open')) { setMenu(false); menuBtn.focus(); } };
  document.addEventListener('keydown', onKey);
  $('[data-skip]', root).addEventListener('click', () => $('#view', root).focus());

  function drawBranch() {
    const list = myBranches().filter(b => b.active !== false);
    for (const box of $$('[data-branch]', root)) {
      render(box, list.length > 1
        ? html`<select aria-label="Cabang aktif">${list.map(b => html`<option value="${b.id}" ${b.id === state.branchId && raw('selected')}>${b.name}</option>`)}</select>`
        : html`<span class="branch-name">${branch()?.name || 'Tanpa cabang'}</span>`);
    }
  }
  delegate(root, 'change', '[data-branch] select', (e, t) => setBranch(t.value));

  function drawNet() {
    const list = outbox();
    const failed = list.filter(e => e.status === 'failed').length;
    const el = $('[data-net]', root);
    el.className = `net ${!navigator.onLine ? 'net-off' : failed ? 'net-fail' : list.length ? 'net-wait' : ''}`;
    const label = !navigator.onLine ? 'Offline' : failed ? `${failed} gagal` : list.length ? `${list.length} antre` : 'Online';
    el.setAttribute('aria-label', `Status sinkronisasi: ${label}`);
    render(el, html`${icon(navigator.onLine ? 'online' : 'offline', 18)}<span>${label}${!navigator.onLine && list.length ? ` (${list.length})` : ''}</span>`);
  }

  function showOutbox() {
    openModal({
      title: 'Sinkronisasi',
      body: html`<div data-list></div>`,
      footer: html`<button type="button" class="btn" data-close>Tutup</button><button type="button" class="btn btn-primary" data-check>Periksa sekarang</button>`,
      onMount: el => {
        const draw = () => {
          const list = outbox();
          render($('[data-list]', el), !list.length
            ? empty('Semua transaksi sudah tersimpan di server', navigator.onLine ? '' : 'Perangkat sedang offline. Penjualan baru akan masuk antrean.')
            : html`<ul class="rows">${list.map(e => html`<li>
                <div><strong>${e.number}</strong><small>${fmtDateTime(e.at)}, ${rupiah(e.total)}</small>
                <small class="${e.status === 'failed' && 'text-danger'}">${!isMine(e) ? `Terkirim saat ${e.sale.cashierName} login lagi di perangkat ini`
                  : e.status === 'failed' ? `Gagal: ${e.error}` : 'Menunggu konfirmasi server'}</small></div>
                ${isMine(e) && e.status === 'failed' && html`<div class="row-actions">
                  <button type="button" class="btn btn-sm" data-resend="${e.txId}">Kirim ulang</button>
                  <button type="button" class="btn btn-sm btn-danger" data-drop="${e.txId}">Buang</button></div>`}
              </li>`)}</ul>`);
        };
        draw();
        const off = on('sync', draw);
        el.addEventListener('close', off);
        delegate(el, 'click', '[data-check]', async () => {
          if (!navigator.onLine) return toast('Masih offline.', 'error');
          await reconcile();
          draw();
        });
        delegate(el, 'click', '[data-resend]', async (ev, t) => {
          const item = outbox().find(x => x.txId === t.dataset.resend);
          if (!item) return;
          if (!navigator.onLine) return toast('Masih offline.', 'error');
          try {
            if (await onServer(item)) {
              removeFromOutbox(item.txId);
              return toast('Transaksi ini sudah diterima server.');
            }
            const stock = await fetchStock(item.branchId);
            addToOutbox({ ...item, status: 'pending', error: '' });
            sendSaleBatch(item.sale, stock);
            toast('Dikirim ulang.');
          } catch (err) { toast(errorText(err), 'error'); }
        });
        delegate(el, 'click', '[data-drop]', async (ev, t) => {
          if (await confirmDialog({ title: 'Buang transaksi ini?', message: 'Transaksi tidak akan masuk ke laporan. Catat dulu nomornya bila uang sudah diterima.', danger: true, confirmText: 'Buang' })) {
            removeFromOutbox(t.dataset.drop);
            draw();
          }
        });
      },
    });
  }

  function drawTheme() {
    const dark = currentTheme() === 'dark';
    const label = dark ? 'Pakai mode terang' : 'Pakai mode gelap';
    for (const btn of $$('[data-theme-toggle]', root)) {
      btn.setAttribute('aria-label', label);
      btn.title = label;
      render(btn, html`${icon(dark ? 'sun' : 'moon')}${btn.classList.contains('btn') && html`<span>${label}</span>`}`);
    }
  }

  function drawBell(count) {
    const bell = $('[data-bell]', root);
    bell.setAttribute('aria-label', count ? `Notifikasi, ${count} belum dibaca` : 'Notifikasi');
    render(bell, html`${icon('bell')}${count > 0 && html`<span class="badge">${count > 99 ? '99+' : count}</span>`}`);
  }

  let stopNotif = null;
  const listen = () => {
    stopNotif?.();
    drawBell(0);
    if (state.branchId) stopNotif = watchNotifications(state.branchId, list => drawBell(list.filter(isUnread).length));
  };

  $('[data-net]', root).addEventListener('click', showOutbox);
  for (const btn of $$('[data-theme-toggle]', root)) btn.addEventListener('click', () => { toggleTheme(); drawTheme(); });

  drawBranch(); drawNet(); drawTheme(); listen();

  const offs = [
    on('online', ok => { drawNet(); toast(ok ? 'Kembali online. Menyinkronkan data.' : 'Offline. Penjualan disimpan di perangkat dulu.', ok ? 'ok' : 'error'); }),
    on('sync', drawNet),
    on('branch', listen),
    on('change', () => {
      drawBranch();
      render($('[data-nav]', root), nav());
      $('[data-store]', root).textContent = state.settings.name;
      markActive();
    }),
  ];

  let current = '';
  function markActive() {
    for (const a of root.querySelectorAll('[data-route]')) {
      if (a.dataset.route === current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }

  return {
    outlet: $('#view', root),
    setRoute(route) {
      current = route.path;
      $('#page-title', root).textContent = route.label;
      document.title = `${route.label} - ${APP_NAME}`;
      markActive();
    },
    destroy() {
      offs.forEach(o => o());
      stopNotif?.();
      document.removeEventListener('keydown', onKey);
      document.querySelectorAll('dialog.modal').forEach(d => d.remove());
    },
  };
}
