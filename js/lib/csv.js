// CSV dengan BOM (dibaca Excel), aman dari formula injection.
const guard = v => (typeof v === 'string' && /^[=+\-@\t]/.test(v) ? `'${v}` : v);
const cell = v => {
  const s = String(guard(v) ?? '');
  return /[",;\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function toCsv(header, rows) {
  const lines = [header, ...rows].map(r => r.map(cell).join(','));
  return new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

export function parseCsv(text) {
  const src = text.replace(/^\ufeff/, '');
  const first = src.split(/\r?\n/, 1)[0] || '';
  const delim = (first.match(/;/g)?.length || 0) > (first.match(/,/g)?.length || 0) ? ';' : ',';
  const rows = [];
  let row = [], val = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { val += '"'; i++; }
      else if (c === '"') quoted = false;
      else val += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(val); val = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(val); val = '';
      rows.push(row); row = [];
    } else val += c;
  }
  if (val !== '' || row.length) { row.push(val); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ''));
}
