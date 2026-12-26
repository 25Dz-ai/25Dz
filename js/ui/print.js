// Cetak lewat dialog browser. Hanya #print-area yang ikut tercetak (lihat css/print.css).
import { render } from '../lib/dom.js';

export async function printContent(content, { margin = '12mm' } = {}) {
  let area = document.getElementById('print-area');
  if (!area) {
    area = document.createElement('div');
    area.id = 'print-area';
    document.body.append(area);
  }
  render(area, content);
  let style = document.getElementById('print-page');
  if (!style) {
    style = document.createElement('style');
    style.id = 'print-page';
    document.head.append(style);
  }
  style.textContent = `@media print { @page { margin: ${margin}; } }`;
  await Promise.all([...area.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  window.print();
}
