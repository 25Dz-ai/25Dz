import test from 'node:test';
import assert from 'node:assert/strict';
import { toCsv, parseCsv } from '../js/lib/csv.js';
import { toXlsx } from '../js/lib/xlsx.js';
import { toPdf } from '../js/lib/pdf.js';
import { code128Modules, ean13Check, isEan13, generateEan13, barcodeSvg } from '../js/lib/barcode.js';
import { parseNumber, parseImport, IMPORT_HEADERS } from '../js/lib/product-import.js';
import { chunkEntries } from '../js/lib/chunk.js';

test('CSV: BOM, tanda kutip, pemisah titik koma, dan penangkal formula', async () => {
  const blob = toCsv(['nama', 'harga'], [['Teh "botol", dingin', 5000], ['=1+1', -5]]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const rows = parseCsv(await blob.text());
  assert.deepEqual(rows, [['nama', 'harga'], ['Teh "botol", dingin', '5000'], ["'=1+1", '-5']]);
  assert.deepEqual(parseCsv('a;b\r\n1,5;2\n'), [['a', 'b'], ['1,5', '2']]);
});

test('XLSX: arsip ZIP berisi sel teks dan angka', async () => {
  const bytes = Buffer.from(await toXlsx(['Produk', 'Harga'], [['Kopi & Teh', 18000]], 'Produk/1').arrayBuffer());
  assert.equal(bytes.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
  const text = bytes.toString('utf8');
  assert.ok(text.includes('<t xml:space="preserve">Kopi &amp; Teh</t>'));
  assert.ok(text.includes('<v>18000</v>'));
  assert.ok(text.includes('<sheet name="Produk 1"'));
});

test('PDF: tabel silang (xref) menunjuk ke objek yang benar, banyak halaman', async () => {
  const rows = Array.from({ length: 120 }, (_, i) => [`Barang ${i} “é”`, 'Rp10.000']);
  const blob = toPdf({ title: 'Laporan é', columns: [{ label: 'Nama' }, { label: 'Total', align: 'right' }], rows, footer: ['Total (x)'] });
  const bytes = Buffer.from(await blob.arrayBuffer());
  const text = bytes.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.endsWith('%%EOF'));
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  const table = text.slice(xref).split('\n').slice(3);
  const count = Number(text.slice(xref).split('\n')[1].split(' ')[1]) - 1;
  for (let i = 0; i < count; i++) assert.ok(text.slice(Number(table[i].slice(0, 10))).startsWith(`${i + 1} 0 obj`));
  assert.ok(Number(text.match(/\/Count (\d+)/)[1]) >= 3);
});

test('barcode: digit cek EAN-13 dan pola Code 128', () => {
  assert.equal(ean13Check('400638133393'), 1);
  assert.ok(isEan13('4006381333931'));
  assert.ok(!isEan13('4006381333932'));
  assert.ok(isEan13(generateEan13()));
  assert.equal(code128Modules('A').length, 46);
  assert.throws(() => code128Modules('é'));
  assert.match(barcodeSvg('SKU-1'), /aria-label="Barcode SKU-1"/);
});

test('impor produk: angka Indonesia, duplikat, dan kolom wajib', () => {
  assert.equal(parseNumber('Rp10.000'), 10000);
  assert.equal(parseNumber('12.500,50'), 12500.5);
  assert.equal(parseNumber(''), null);
  assert.ok(Number.isNaN(parseNumber('abc')));
  assert.throws(() => parseImport([['nama']]), /wajib ada/);
  const row = (nama, sku, harga) => IMPORT_HEADERS.map(h => ({ nama, sku, harga_jual: harga })[h] ?? '');
  const out = parseImport([IMPORT_HEADERS, row('Kopi', 'K1', '18.000'), row('Teh', 'K1', '5000'), row('', 'T2', 'x')], [{ sku: 'T2', variants: [] }]);
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].price, 18000);
  assert.equal(out.errors.length, 2);
  assert.match(out.errors[0].problems, /sku sudah dipakai/);
});

test('impor produk: harga jual kosong ditolak, bukan dianggap Rp0', () => {
  const row = IMPORT_HEADERS.map(h => ({ nama: 'Tanpa harga' })[h] ?? '');
  const out = parseImport([IMPORT_HEADERS, row], []);
  assert.equal(out.rows.length, 0);
  assert.equal(out.errors[0].problems, 'harga_jual kosong');
});

test('pemulihan backup dipecah menurut jumlah dan ukuran dokumen', () => {
  const small = Array.from({ length: 900 }, (_, i) => [`a/${i}`, { n: i }]);
  assert.deepEqual(chunkEntries(small).map(g => g.length), [400, 400, 100]);
  const big = Array.from({ length: 5 }, (_, i) => [`p/${i}`, { image: 'x'.repeat(1_500_000) }]);
  assert.deepEqual(chunkEntries(big).map(g => g.length), [2, 2, 1]);
  assert.equal(chunkEntries([]).length, 0);
});
