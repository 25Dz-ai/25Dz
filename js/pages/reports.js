import { html, render, $, raw } from '../lib/dom.js';
import { state } from '../core/state.js';
import { can, myBranches } from '../core/permissions.js';
import { watchCatalog, branchProducts, sellables, loadCosts, costAt } from '../services/catalog.js';
import { fetchStock, minOf } from '../services/stock.js';
import { fetchSales, fetchRefunds } from '../services/sales.js';
import { fetchExpenses } from '../services/expenses.js';
import { fetchShifts } from '../services/shifts.js';
import { REPORTS, buildReport, withCosts } from '../lib/reporting.js';
import { rupiah, num, fmtDate } from '../lib/format.js';
import { rangeFilter } from '../ui/range.js';
import { exportButtons, bindExport } from '../ui/export.js';
import { empty, loading, errorState } from '../ui/states.js';

export default async function reports(root, params) {
  await watchCatalog();
  const branches = myBranches();
  let report = null, token = 0;

  render(root, html`<div class="page-head">
      <div class="filters">
        <select aria-label="Jenis laporan" data-type>${Object.entries(REPORTS).map(([k, l]) => html`<option value="${k}" ${params.jenis === k && raw('selected')}>${l}</option>`)}</select>
        <div data-range></div>
        ${branches.length > 1 && html`<select aria-label="Cabang" data-branchpick><option value="">Semua cabang (gabungan)</option>${branches.map(b => html`<option value="${b.id}" ${b.id === state.branchId && raw('selected')}>${b.name}</option>`)}</select>`}
      </div>
      ${can('reports', 'export') && exportButtons()}
    </div>
    <div data-out></div>`);

  const getRange = rangeFilter($('[data-range]', root), { initial: 'month', onChange: () => load() });
  const out = $('[data-out]', root);
  const type = $('[data-type]', root);
  const picker = $('[data-branchpick]', root);
  const ids = () => (picker?.value ? [picker.value] : picker ? branches.map(b => b.id) : [state.branchId]);

  async function gather(kind, r, list) {
    const needSales = ['profit', 'daily', 'transactions', 'best', 'worst', 'payments', 'cashiers'].includes(kind);
    const needCost = ['profit', 'daily', 'best', 'stock'].includes(kind);
    const [tx, refunds, expenses, costs, shifts] = await Promise.all([
      needSales ? fetchSales(list, r.from, r.to) : [],
      needSales ? fetchRefunds(list, r.from, r.to) : [],
      ['profit', 'daily', 'expenses'].includes(kind) ? fetchExpenses(list, r.from, r.to) : [],
      needCost ? loadCosts() : new Map(),
      kind === 'shifts' ? fetchShifts(list, r.from, r.to) : [],
    ]);
    const data = { ...withCosts(tx, refunds, costs), expenses, shifts, items: [], stockRows: [] };
    if (kind === 'worst') {
      const seen = new Map(list.flatMap(b => sellables(branchProducts(b))).filter(s => s.active).map(s => [s.key, s]));
      data.items = [...seen.values()];
    }
    if (kind === 'stock') {
      for (const b of list) {
        const stock = await fetchStock(b);
        const name = branches.find(x => x.id === b)?.name || '';
        for (const s of sellables(branchProducts(b)).filter(x => x.trackStock)) {
          data.stockRows.push({ branch: name, name: s.name, sku: s.sku, qty: stock.get(s.key)?.qty || 0, min: minOf(stock.get(s.key), s), cost: costAt(costs.get(s.productId), s.key) });
        }
      }
    }
    return data;
  }

  const cell = (v, c) => (typeof v !== 'number' ? v : c.type === 'money' ? rupiah(v) : num(v));

  async function load() {
    const mine = ++token;
    report = null;
    render(out, loading('Menghitung laporan'));
    const kind = type.value;
    const r = getRange();
    try {
      const data = await gather(kind, r, ids());
      if (mine !== token) return;
      const period = kind === 'stock' ? `Per ${fmtDate(Date.now())}` : `${fmtDate(r.from)} sampai ${fmtDate(r.to)}`;
      const scope = picker && !picker.value ? 'Semua cabang' : branches.find(b => b.id === ids()[0])?.name || '';
      report = { ...buildReport(kind, data), subtitle: `${state.settings.name}, ${scope}, ${period}` };
      render(out, html`<section class="panel">
        <h2>${report.title}</h2><p class="muted">${report.subtitle}</p>
        ${report.rows.length ? html`<div class="table-wrap"><table class="table">
          <thead><tr>${report.columns.map(c => html`<th scope="col" class="${c.type && 'num'}">${c.label}</th>`)}</tr></thead>
          <tbody>${report.rows.slice(0, 500).map(row => html`<tr>${row.map((v, i) => html`<td data-label="${report.columns[i].label}" class="${report.columns[i].type && 'num'}">${cell(v, report.columns[i])}</td>`)}</tr>`)}</tbody>
        </table></div>
        ${report.rows.length > 500 && html`<p class="muted">Menampilkan 500 dari ${report.rows.length} baris. Ekspor untuk melihat semua.</p>`}
        ${report.footer.map(f => html`<p class="report-foot">${f}</p>`)}`
        : empty('Tidak ada data untuk periode ini')}
      </section>`);
    } catch (err) {
      if (mine !== token) return;
      console.error(err);
      render(out, errorState(err));
      $('[data-retry]', out).addEventListener('click', load);
    }
  }

  type.addEventListener('change', load);
  picker?.addEventListener('change', load);
  bindExport(root, () => report);
  await load();
}
