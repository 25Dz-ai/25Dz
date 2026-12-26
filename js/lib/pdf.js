// PDF tabel sederhana (A4, Helvetica) untuk ekspor laporan.
const W_ASCII = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];

const clean = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '?');
const width = (s, size) => [...s].reduce((a, c) => a + (W_ASCII[c.charCodeAt(0) - 32] || 556), 0) * size / 1000;
const fit = (s, max, size) => {
  if (width(s, size) <= max) return s;
  while (s && width(`${s}..`, size) > max) s = s.slice(0, -1);
  return `${s}..`;
};
const escPdf = s => s.replace(/[\\()]/g, '\\$&');

// columns: [{ label, align?: 'right', weight?: number }], rows: array of arrays (string)
export function toPdf({ title, subtitle = '', columns, rows, footer = [] }) {
  const landscape = columns.length > 6;
  const [PW, PH] = landscape ? [842, 595] : [595, 842];
  const M = 36, size = 8.5, lh = 16;
  const totalW = PW - 2 * M;
  const weights = columns.map(c => c.weight || 1);
  const sumW = weights.reduce((a, b) => a + b, 0);
  const cw = weights.map(w => totalW * w / sumW);
  const pages = [];
  let ops = [], y = 0;
  const text = (x, yy, s, sz = size, bold = false) =>
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${sz} Tf ${x.toFixed(1)} ${yy.toFixed(1)} Td (${escPdf(s)}) Tj ET`);
  const rule = yy => ops.push(`0.6 w ${M} ${yy} m ${PW - M} ${yy} l S`);
  const row = (cells, bold) => {
    let x = M;
    cells.forEach((c, i) => {
      const s = fit(clean(c), cw[i] - 8, size);
      const right = columns[i].align === 'right';
      text(right ? x + cw[i] - 4 - width(s, size) : x + 2, y, s, size, bold);
      x += cw[i];
    });
  };
  const newPage = () => {
    ops = []; pages.push(ops);
    y = PH - M - 8;
    if (pages.length === 1) {
      text(M, y, clean(title), 15, true); y -= 16;
      if (subtitle) { text(M, y, clean(subtitle), 9); y -= 14; }
      y -= 6;
    }
    row(columns.map(c => c.label), true);
    rule(y - 5); y -= lh + 2;
  };
  newPage();
  for (const r of rows) { if (y < M + 30) newPage(); row(r); y -= lh; }
  rule(y + 8);
  for (const f of footer) { if (y < M + 20) newPage(); y -= 4; text(M, y, clean(f), 10, true); y -= 12; }

  const objs = [];
  const add = s => (objs.push(s), objs.length);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('PAGES');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = pages.map((p, i) => {
    const stream = p.concat(`BT /F1 7 Tf ${PW - M - 60} 20 Td (Halaman ${i + 1} dari ${pages.length}) Tj ET`).join('\n');
    const c = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${c} 0 R >>`);
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let out = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: 'application/pdf' });
}
