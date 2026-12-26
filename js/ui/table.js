// Tabel dengan pencarian, filter, urut, dan pagination. Di layar sempit baris menjadi blok berlabel.
import { html, render, $, delegate, debounce, raw } from '../lib/dom.js';
import { empty } from './states.js';
import { icon } from './icons.js';

export function dataTable(el, {
  columns, rows = [], searchKeys = [], searchPlaceholder = 'Cari', filters = [], pageSize = 25,
  emptyTitle = 'Belum ada data', emptyText = '', rowActions, onAction, footer,
}) {
  const st = { q: '', page: 0, sort: null, dir: 1, filters: Object.fromEntries(filters.map(f => [f.key, ''])) };
  let data = rows;

  render(el, html`
    ${(searchKeys.length > 0 || filters.length > 0) && html`<div class="toolbar">
      ${searchKeys.length > 0 && html`<label class="search">${icon('search', 18)}<input type="search" data-q placeholder="${searchPlaceholder}" aria-label="${searchPlaceholder}"></label>`}
      ${filters.map(f => html`<select data-filter="${f.key}" aria-label="${f.label}">
        <option value="">${f.label}: semua</option>${f.options.map(([v, l]) => html`<option value="${v}">${l}</option>`)}
      </select>`)}
    </div>`}
    <div data-body></div>`);
  const body = $('[data-body]', el);

  function view() {
    let list = data;
    if (st.q) {
      const q = st.q.toLowerCase();
      list = list.filter(r => searchKeys.some(k => String(typeof k === 'function' ? k(r) : r[k] ?? '').toLowerCase().includes(q)));
    }
    for (const f of filters) {
      const v = st.filters[f.key];
      if (v !== '') list = list.filter(r => (f.match ? f.match(r, v) : String(r[f.key]) === v));
    }
    if (st.sort != null) {
      const c = columns[st.sort];
      const val = c.sortValue || (r => r[c.key]);
      list = [...list].sort((a, b) => {
        const x = val(a), y = val(b);
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'id')) * st.dir;
      });
    }
    return list;
  }

  function draw() {
    const list = view();
    const pages = Math.max(1, Math.ceil(list.length / pageSize));
    st.page = Math.min(st.page, pages - 1);
    const slice = list.slice(st.page * pageSize, (st.page + 1) * pageSize);
    if (!list.length) {
      render(body, data.length ? empty('Tidak ada yang cocok', 'Ubah kata kunci atau filter.') : empty(emptyTitle, emptyText));
      return;
    }
    render(body, html`
      <div class="table-wrap"><table class="table">
        <thead><tr>${columns.map((c, i) => html`<th scope="col" class="${c.align === 'right' && 'num'}" ${st.sort === i && raw(`aria-sort="${st.dir > 0 ? 'ascending' : 'descending'}"`)}>
          ${c.noSort ? c.label : html`<button type="button" data-sort="${i}">${c.label}${st.sort === i ? (st.dir > 0 ? ' ↑' : ' ↓') : ''}</button>`}</th>`)}
          ${rowActions && html`<th scope="col"><span class="sr-only">Aksi</span></th>`}</tr></thead>
        <tbody>${slice.map((r, ri) => html`<tr>
          ${columns.map(c => html`<td data-label="${c.label}" class="${c.align === 'right' && 'num'} ${c.cls}">${c.render ? c.render(r) : r[c.key] ?? '-'}</td>`)}
          ${rowActions && html`<td class="actions" data-row="${st.page * pageSize + ri}">${rowActions(r)}</td>`}
        </tr>`)}</tbody>
        ${footer && html`<tfoot>${footer(list)}</tfoot>`}
      </table></div>
      <div class="pager">
        <span>${list.length} data</span>
        ${pages > 1 && html`<div>
          <button type="button" class="btn-icon" data-page="-1" aria-label="Halaman sebelumnya" ${st.page === 0 && 'disabled'}>${icon('left')}</button>
          <span>${st.page + 1} / ${pages}</span>
          <button type="button" class="btn-icon" data-page="1" aria-label="Halaman berikutnya" ${st.page >= pages - 1 && 'disabled'}>${icon('right')}</button>
        </div>`}
      </div>`);
  }

  $('[data-q]', el)?.addEventListener('input', debounce(e => { st.q = e.target.value.trim(); st.page = 0; draw(); }));
  delegate(el, 'change', '[data-filter]', (e, t) => { st.filters[t.dataset.filter] = t.value; st.page = 0; draw(); });
  delegate(el, 'click', '[data-page]', (e, t) => { st.page += Number(t.dataset.page); draw(); });
  delegate(el, 'click', '[data-sort]', (e, t) => {
    const i = Number(t.dataset.sort);
    st.dir = st.sort === i ? -st.dir : 1;
    st.sort = i;
    draw();
  });
  delegate(el, 'click', '.actions [data-act]', (e, t) => {
    const row = view()[Number(t.closest('[data-row]').dataset.row)];
    if (row) onAction?.(t.dataset.act, row);
  });
  draw();
  return { setRows(r) { data = r; draw(); }, current: view };
}

export const actionBtn = (act, iconName, label) =>
  html`<button type="button" class="btn-icon" data-act="${act}" aria-label="${label}" title="${label}">${icon(iconName, 18)}</button>`;
