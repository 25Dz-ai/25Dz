// Ringkasan bisnis. Periode terpilih dipantau langsung (real-time).
import { html, render, $, delegate } from '../lib/dom.js';
import { db, collection, query, getDocs, orderBy, limit } from '../core/firebase.js';
import { state } from '../core/state.js';
import { can, myBranches } from '../core/permissions.js';
import { watchCatalog, branchProducts, sellables, loadCosts } from '../services/catalog.js';
import { fetchStock, minOf } from '../services/stock.js';
import { fetchSales, fetchRefunds, watchSalesRange } from '../services/sales.js';
import { fetchExpenses } from '../services/expenses.js';
import { summarize, productSales, isSale } from '../lib/calc.js';
import { withCosts, chartBuckets } from '../lib/reporting.js';
import { rupiah, num, fmtDateTime } from '../lib/format.js';
import { rangeFilter } from '../ui/range.js';
import { barChart } from '../ui/charts.js';
import { empty, loading, errorText } from '../ui/states.js';
import { statusBadge } from './transactions.js';

const CHARTS = { day: 'Harian', week: 'Mingguan', month: 'Bulanan' };

function delta(now, before) {
  if (!before) return now ? 'Periode sebelumnya kosong' : 'Belum ada data';
  const pct = Math.round((now - before) / Math.abs(before) * 100);
  return `${pct > 0 ? 'Naik' : pct < 0 ? 'Turun' : 'Sama'}${pct ? ` ${Math.abs(pct)}%` : ''} dari periode sebelumnya`;
}

export default async function dashboard(root) {
  await watchCatalog();
  const branches = myBranches().filter(b => b.active !== false);
  let scope = 'current', chart = 'day', stops = [], token = 0;

  render(root, html`<div class="page-head">
      <div data-range></div>
      ${branches.length > 1 && html`<select aria-label="Cakupan cabang" data-scope><option value="current">Cabang aktif</option><option value="all">Semua cabang</option></select>`}
    </div>
    <div data-stats>${loading()}</div>
    <section class="panel">
      <div class="panel-head"><h2>Grafik penjualan</h2>
        <div class="segmented" role="group" aria-label="Kelompok grafik">${Object.entries(CHARTS).map(([k, l]) => html`<button type="button" data-chart="${k}" aria-pressed="${String(k === chart)}">${l}</button>`)}</div></div>
      <div data-graph></div>
    </section>
    <div class="two-col">
      <section class="panel"><h2>Produk terlaris</h2><div data-top></div></section>
      <section class="panel"><h2>Produk hampir habis</h2><div data-low></div></section>
      <section class="panel"><h2>Transaksi terbaru</h2><div data-recent></div></section>
      ${can('audit', 'view') && html`<section class="panel"><h2>Aktivitas pengguna</h2><div data-activity></div></section>`}
    </div>`);

  const getRange = rangeFilter($('[data-range]', root), { onChange: () => load() });
  const ids = () => (scope === 'all' ? branches.map(b => b.id) : [state.branchId]);
  const stopAll = () => { stops.forEach(s => s()); stops = []; };

  async function load() {
    const mine = ++token;
    stopAll();
    const r = getRange();
    try {
      const [prevTx, prevRefunds, costs] = await Promise.all([fetchSales(ids(), r.prevFrom, r.prevTo), fetchRefunds(ids(), r.prevFrom, r.prevTo), loadCosts()]);
      if (mine !== token) return;
      const prevData = withCosts(prevTx, prevRefunds, costs);
      const previous = summarize(prevData.transactions, prevData.refunds);
      const live = new Map();
      let timer;
      // Setiap penjualan atau refund baru menggambar ulang ringkasan.
      const listen = (name, branchId) => new Promise(resolve => {
        stops.push(watchSalesRange(branchId, name, r.from, r.to, list => {
          live.set(`${branchId}/${name}`, list);
          resolve();
          clearTimeout(timer);
          timer = setTimeout(() => mine === token && draw(r, live, costs, previous), 150);
        }, err => { render($('[data-stats]', root), empty('Gagal memuat', errorText(err))); resolve(); }));
      });
      await Promise.all(ids().flatMap(b => [listen('transactions', b), listen('refunds', b)]));
    } catch (err) {
      if (mine === token) render($('[data-stats]', root), empty('Gagal memuat', errorText(err)));
    }
  }

  async function draw(r, live, costs, previous) {
    const all = name => [...live.entries()].filter(([k]) => k.endsWith(`/${name}`)).flatMap(([, v]) => v).sort((a, b) => b.createdAt - a.createdAt);
    const data = withCosts(all('transactions'), all('refunds'), costs);
    const expenses = await fetchExpenses(ids(), r.from, r.to);
    const now = summarize(data.transactions, data.refunds, expenses);
    const stocks = await Promise.all(ids().map(async b => ({ b, map: await fetchStock(b) })));
    const low = stocks.flatMap(({ b, map }) => sellables(branchProducts(b)).filter(s => s.active && s.trackStock)
      .map(s => ({ ...s, left: map.get(s.key)?.qty || 0, min: minOf(map.get(s.key), s), branch: branches.find(x => x.id === b)?.name }))
      .filter(s => s.left <= s.min)).sort((a, b) => a.left - b.left);
    if (!$('[data-stats]', root)) return;
    const productCount = scope === 'all' ? new Set(ids().flatMap(b => branchProducts(b).map(p => p.id))).size : branchProducts().length;

    const stat = (label, value, note = '', big = false) => html`<div class="stat ${big && 'stat-main'}"><dt>${label}</dt><dd>${value}</dd>${note && html`<small>${note}</small>`}</div>`;
    render($('[data-stats]', root), html`<dl class="stats">
      ${stat(`Penjualan, ${r.label.toLowerCase()}`, rupiah(now.netSales + now.tax), delta(now.netSales + now.tax, previous.netSales + previous.tax), true)}
      ${stat('Transaksi', num(now.count), delta(now.count, previous.count))}
      ${stat('Laba kotor', rupiah(now.grossProfit), delta(now.grossProfit, previous.grossProfit))}
      ${stat('Pengeluaran', rupiah(now.expense))}
      ${stat('Produk', num(productCount))}
      ${stat('Stok menipis', num(low.length))}
    </dl>`);

    const top = productSales(data.transactions, data.refunds).filter(p => p.qty > 0).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 5);
    render($('[data-top]', root), top.length ? html`<ol class="rows">${top.map(p => html`<li><div><strong>${p.name}</strong><small>${num(p.qty)} terjual</small></div><span>${rupiah(p.revenue)}</span></li>`)}</ol>` : empty('Belum ada penjualan'));
    render($('[data-low]', root), low.length ? html`<ul class="rows">${low.slice(0, 6).map(s => html`<li><div><strong>${s.name}</strong><small>${scope === 'all' ? s.branch : `Minimum ${num(s.min)}`}</small></div><span class="${s.left <= 0 ? 'text-danger' : 'text-warn'}">${s.left <= 0 ? 'Habis' : `Sisa ${num(s.left)}`}</span></li>`)}</ul>
      ${low.length > 6 && html`<a href="#/inventory">Lihat semua ${low.length}</a>`}` : empty('Stok aman'));
    const recent = data.transactions.slice(0, 6);
    render($('[data-recent]', root), recent.length ? html`<ul class="rows">${recent.map(t => html`<li><div><strong class="mono">${t.number}</strong><small>${fmtDateTime(t.createdAt)}, ${t.cashierName}</small></div><div class="row-end"><span>${rupiah(t.total)}</span>${statusBadge(t.status)}</div></li>`)}</ul>` : empty('Belum ada transaksi'));
  }

  async function drawChart() {
    const host = $('[data-graph]', root);
    render(host, loading());
    const buckets = chartBuckets(chart);
    try {
      const txs = await fetchSales(ids(), buckets[0].from, buckets.at(-1).to);
      const values = buckets.map(b => txs.filter(t => isSale(t) && t.createdAt >= b.from && t.createdAt <= b.to).reduce((a, t) => a + t.total - (t.refunded?.amount || 0), 0));
      render(host, values.some(v => v > 0)
        ? barChart({ labels: buckets.map(b => b.label), series: [{ name: 'Penjualan', values }], width: host.clientWidth })
        : empty('Belum ada penjualan untuk digambar'));
    } catch (err) { render(host, empty('Gagal memuat grafik', errorText(err))); }
  }

  async function drawActivity() {
    const host = $('[data-activity]', root);
    if (!host) return;
    const snap = await getDocs(query(collection(db, 'auditLogs'), orderBy('at', 'desc'), limit(8)));
    const list = snap.docs.map(d => d.data());
    render(host, list.length ? html`<ul class="rows">${list.map(a => html`<li><div><strong>${a.action}</strong><small>${a.userName}, ${fmtDateTime(a.at)}</small></div></li>`)}</ul>` : empty('Belum ada aktivitas'));
  }

  $('[data-scope]', root)?.addEventListener('change', e => { scope = e.target.value; load(); drawChart(); });
  delegate(root, 'click', '[data-chart]', (e, t) => {
    chart = t.dataset.chart;
    root.querySelectorAll('[data-chart]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
    drawChart();
  });
  load(); drawChart(); drawActivity().catch(e => render($('[data-activity]', root), empty('Gagal memuat', errorText(e))));
  return stopAll;
}
