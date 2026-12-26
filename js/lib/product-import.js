// Validasi tabel impor produk (fungsi murni).
export const IMPORT_HEADERS = ['nama', 'sku', 'barcode', 'kategori', 'harga_jual', 'harga_modal', 'stok', 'minimum_stok', 'satuan', 'deskripsi', 'status'];

// Terima "10000", "10.000", "Rp10.000", "12.500,50".
export function parseNumber(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/rp|\s/gi, '');
  if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function parseImport(table, existing = []) {
  if (!table.length) throw new Error('File kosong.');
  const header = table[0].map(h => String(h).trim().toLowerCase().replace(/\s+/g, '_'));
  if (!header.includes('nama') || !header.includes('harga_jual')) throw new Error('Kolom "nama" dan "harga_jual" wajib ada. Unduh contoh formatnya.');
  const used = { sku: new Set(), barcode: new Set() };
  for (const p of existing) {
    for (const x of [p, ...(p.variants || [])]) {
      if (x.sku) used.sku.add(x.sku.toLowerCase());
      if (x.barcode) used.barcode.add(x.barcode.toLowerCase());
    }
  }
  const rows = [], errors = [];
  table.slice(1).forEach((line, n) => {
    const get = name => String(line[header.indexOf(name)] ?? '').trim().replace(/^'/, '');
    const problems = [];
    const name = get('nama');
    const price = parseNumber(get('harga_jual'));
    const cost = parseNumber(get('harga_modal')) ?? 0;
    const stock = parseNumber(get('stok'));
    const minStock = parseNumber(get('minimum_stok')) ?? 0;
    if (!name) problems.push('nama kosong');
    if (price === null) problems.push('harga_jual kosong'); // null >= 0 bernilai true, jadi dicek terpisah
    else if (!(price >= 0)) problems.push('harga_jual tidak valid');
    if (!(cost >= 0)) problems.push('harga_modal tidak valid');
    if (stock !== null && !(stock >= 0)) problems.push('stok tidak valid');
    if (!(minStock >= 0)) problems.push('minimum_stok tidak valid');
    for (const field of ['sku', 'barcode']) {
      const v = get(field).toLowerCase();
      if (!v) continue;
      if (used[field].has(v)) problems.push(`${field} sudah dipakai`);
      else used[field].add(v);
    }
    if (problems.length) errors.push({ row: n + 2, name, problems: problems.join(', ') });
    else rows.push({
      name, sku: get('sku'), barcode: get('barcode'), category: get('kategori'), price: Math.round(price), cost: Math.round(cost), stock, minStock,
      unit: get('satuan') || 'pcs', description: get('deskripsi'), active: !/^(nonaktif|tidak|0)$/i.test(get('status')),
    });
  });
  return { rows, errors };
}
