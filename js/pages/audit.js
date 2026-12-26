// Audit log: siapa melakukan apa dan kapan, berikut nilai sebelum dan sesudahnya.
import { html, render, $ } from '../lib/dom.js';
import { can } from '../core/permissions.js';
import { fetchAuditLogs } from '../services/admin.js';
import { fmtDateTime, deviceLabel, num } from '../lib/format.js';
import { dataTable, actionBtn } from '../ui/table.js';
import { rangeFilter } from '../ui/range.js';
import { openModal } from '../ui/modal.js';
import { loading, errorState } from '../ui/states.js';
import { exportButtons, bindExport } from '../ui/export.js';

const NOISE = /(^|\.)(updatedAt|createdAt|nameLower|deletedAt|id|image|logo)$/;

// Ratakan objek bersarang menjadi "a.b.c" supaya perubahan mudah dibandingkan.
function flatten(value, prefix = '', out = {}) {
  if (Array.isArray(value)) value.forEach((v, i) => flatten(v, prefix ? `${prefix}.${i + 1}` : `${i + 1}`, out));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k, out));
  else if (prefix) out[prefix] = value;
  return out;
}
const show = v => (v === undefined || v === null || v === '' ? '-' : v === true ? 'ya' : v === false ? 'tidak' : typeof v === 'number' ? num(v) : String(v).slice(0, 120));

export function changes(log) {
  const a = flatten(log.before), b = flatten(log.after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter(k => !NOISE.test(k) && show(a[k]) !== show(b[k]))
    .map(k => [k, show(a[k]), show(b[k])]);
}

export default async function audit(root) {
  let list = [], table = null, token = 0;
  render(root, html`<div class="page-head"><div data-range></div>${can('audit', 'export') && exportButtons(['csv', 'xlsx'])}</div><div data-host></div>`);
  const host = $('[data-host]', root);
  const getRange = rangeFilter($('[data-range]', root), { initial: '7d', onChange: () => load() });

  function detail(log) {
    const rows = changes(log);
    openModal({
      title: log.action, size: 'lg',
      body: html`<dl class="info">
          <div><dt>Waktu</dt><dd>${fmtDateTime(log.at)}</dd></div>
          <div><dt>Pengguna</dt><dd>${log.userName}</dd></div>
          <div><dt>Keterangan</dt><dd>${log.detail || '-'}</dd></div>
          <div><dt>Perangkat</dt><dd>${deviceLabel(log.device)}</dd></div>
          <div><dt>Alamat IP</dt><dd>Tidak dicatat (browser tidak menyediakannya)</dd></div>
        </dl>
        ${rows.length > 0 && html`<div class="table-wrap"><table class="table">
          <thead><tr><th scope="col">Kolom</th><th scope="col">Sebelum</th><th scope="col">Sesudah</th></tr></thead>
          <tbody>${rows.slice(0, 80).map(([k, x, y]) => html`<tr><td data-label="Kolom" class="mono">${k}</td><td data-label="Sebelum">${x}</td><td data-label="Sesudah">${y}</td></tr>`)}</tbody>
        </table></div>`}`,
      footer: html`<button type="button" class="btn" data-close>Tutup</button>`,
    });
  }

  async function load() {
    const mine = ++token;
    render(host, loading());
    const r = getRange();
    try { list = await fetchAuditLogs(r.from, r.to); }
    catch (err) {
      if (mine !== token) return;
      render(host, errorState(err));
      $('[data-retry]', host).addEventListener('click', load);
      return;
    }
    if (mine !== token) return;
    const unique = key => [...new Set(list.map(x => x[key]))].sort((a, b) => a.localeCompare(b, 'id')).map(v => [v, v]);
    const fresh = document.createElement('div');
    host.replaceChildren(fresh);
    table = dataTable(fresh, {
      rows: list,
      searchKeys: ['detail', 'action', 'userName'], searchPlaceholder: 'Cari aktivitas atau keterangan',
      filters: [{ key: 'userName', label: 'Pengguna', options: unique('userName') }, { key: 'action', label: 'Aktivitas', options: unique('action') }],
      columns: [
        { key: 'at', label: 'Waktu', render: x => fmtDateTime(x.at) },
        { key: 'userName', label: 'Pengguna' },
        { key: 'action', label: 'Aktivitas' },
        { key: 'detail', label: 'Keterangan', render: x => x.detail || '-' },
      ],
      emptyTitle: 'Belum ada aktivitas di periode ini',
      rowActions: () => actionBtn('view', 'eye', 'Lihat detail'),
      onAction: (act, x) => detail(x),
      footer: list.length >= 1000 ? () => html`<tr><td colspan="5">Hanya 1.000 catatan terbaru yang dimuat. Persempit periodenya.</td></tr>` : undefined,
    });
  }

  bindExport(root, () => ({
    title: 'Audit log', subtitle: getRange().label,
    columns: ['Waktu', 'Pengguna', 'Aktivitas', 'Keterangan', 'Perangkat'].map(label => ({ label })),
    rows: (table?.current() || []).map(x => [fmtDateTime(x.at), x.userName, x.action, x.detail, deviceLabel(x.device)]),
  }));
  await load();
}
