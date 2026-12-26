// Grafik batang SVG (satu atau dua seri) dengan tabel teks untuk pembaca layar.
import { html, raw, esc } from '../lib/dom.js';
import { rupiah } from '../lib/format.js';

const short = n => (Math.abs(n) >= 1e9 ? `${+(n / 1e9).toFixed(1)} M` : Math.abs(n) >= 1e6 ? `${+(n / 1e6).toFixed(1)} jt` : Math.abs(n) >= 1e3 ? `${+(n / 1e3).toFixed(0)} rb` : String(n));

export function barChart({ labels, series, width = 640, height = 190 }) {
  const W = Math.max(280, Math.round(width)), H = height, L = 52, B = 22, T = 8;
  const max = Math.max(1, ...series.flatMap(s => s.values));
  const step = (W - L) / Math.max(1, labels.length);
  const bw = Math.max(2, Math.min(34, (step * 0.72) / series.length));
  const y = v => T + (H - T - B) * (1 - v / max);
  const every = Math.ceil(labels.length / Math.max(3, Math.floor((W - L) / 64)));
  let out = '';
  for (const f of [0, 0.5, 1]) {
    const gy = y(max * f);
    out += `<line class="grid" x1="${L}" x2="${W}" y1="${gy}" y2="${gy}"/><text class="axis" x="${L - 6}" y="${gy + 4}" text-anchor="end">${esc(short(max * f))}</text>`;
  }
  labels.forEach((lab, i) => {
    const x0 = L + i * step + (step - bw * series.length) / 2;
    series.forEach((s, j) => {
      const v = Math.max(0, s.values[i] || 0);
      out += `<rect class="bar bar-${j}" x="${x0 + j * bw}" y="${y(v)}" width="${bw - 1}" height="${H - B - y(v)}"><title>${esc(`${lab} ${s.name}: ${rupiah(v)}`)}</title></rect>`;
    });
    if (i % every === 0) out += `<text class="axis" x="${L + i * step + step / 2}" y="${H - 6}" text-anchor="middle">${esc(lab)}</text>`;
  });
  return html`<figure class="chart">
    ${series.length > 1 && html`<figcaption class="legend">${series.map((s, j) => html`<span><i class="key key-${j}"></i>${s.name}</span>`)}</figcaption>`}
    ${raw(`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Grafik ${esc(series.map(s => s.name).join(' dan '))}">${out}</svg>`)}
    <table class="sr-only"><thead><tr><th>Periode</th>${series.map(s => html`<th>${s.name}</th>`)}</tr></thead>
      <tbody>${labels.map((l, i) => html`<tr><td>${l}</td>${series.map(s => html`<td>${rupiah(s.values[i] || 0)}</td>`)}</tr>`)}</tbody></table>
  </figure>`;
}
