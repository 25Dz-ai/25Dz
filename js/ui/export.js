// Ekspor tabel yang sama ke CSV, Excel, atau PDF.
import { html, delegate, download } from '../lib/dom.js';
import { toCsv } from '../lib/csv.js';
import { toXlsx } from '../lib/xlsx.js';
import { toPdf } from '../lib/pdf.js';
import { num, rupiah, dateKey } from '../lib/format.js';
import { icon } from './icons.js';
import { toast } from './toast.js';

export const exportButtons = (formats = ['csv', 'xlsx', 'pdf']) => html`<div class="export">${formats.map(f =>
  html`<button type="button" class="btn btn-sm" data-export="${f}">${icon('download', 16)}${f === 'xlsx' ? 'Excel' : f.toUpperCase()}</button>`)}</div>`;

// report: { title, subtitle, columns: [{label, align, weight, type}], rows, footer }
// type 'money' | 'number' menyimpan angka asli di CSV/Excel.
export function exportReport(format, report) {
  const slug = `${report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${dateKey()}`;
  if (format === 'pdf') {
    const text = (v, c) => (typeof v !== 'number' ? v : c.type === 'money' ? rupiah(v) : num(v));
    download(`${slug}.pdf`, toPdf({
      title: report.title, subtitle: report.subtitle,
      columns: report.columns.map(c => ({ ...c, align: c.type ? 'right' : c.align })),
      rows: report.rows.map(r => r.map((v, i) => text(v, report.columns[i]))),
      footer: report.footer || [],
    }));
    return;
  }
  const header = report.columns.map(c => c.label);
  if (format === 'csv') download(`${slug}.csv`, toCsv(header, report.rows));
  if (format === 'xlsx') download(`${slug}.xlsx`, toXlsx(header, report.rows, report.title));
}

export function bindExport(root, getReport) {
  return delegate(root, 'click', '[data-export]', (e, t) => {
    try {
      const report = getReport();
      if (!report?.rows.length) return toast('Tidak ada data untuk diekspor.', 'error');
      exportReport(t.dataset.export, report);
    } catch (err) {
      console.error(err);
      toast('Ekspor gagal: ' + err.message, 'error');
    }
  });
}
