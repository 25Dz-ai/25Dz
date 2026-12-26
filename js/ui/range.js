// Filter periode yang dipakai dashboard, transaksi, laporan, pengeluaran, dan audit.
import { html, render, $, raw } from '../lib/dom.js';
import { range, RANGE_LABELS, dateKey } from '../lib/format.js';

export function rangeFilter(el, { initial = 'today', onChange }) {
  const today = dateKey();
  render(el, html`<div class="range">
    <select aria-label="Periode" data-preset>${Object.entries(RANGE_LABELS).map(([v, l]) => html`<option value="${v}" ${v === initial && raw('selected')}>${l}</option>`)}</select>
    <div class="range-custom" hidden>
      <input type="date" aria-label="Dari tanggal" data-from value="${today}" max="${today}">
      <input type="date" aria-label="Sampai tanggal" data-to value="${today}" max="${today}">
    </div>
  </div>`);
  const value = () => {
    const preset = $('[data-preset]', el).value;
    return { preset, label: RANGE_LABELS[preset], ...range(preset, $('[data-from]', el).value, $('[data-to]', el).value) };
  };
  el.addEventListener('change', () => {
    $('.range-custom', el).hidden = $('[data-preset]', el).value !== 'custom';
    onChange(value());
  });
  return value;
}
