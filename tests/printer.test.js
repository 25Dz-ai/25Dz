import test from 'node:test';
import assert from 'node:assert/strict';
import { ascii, wrap, pair, toText, encode, rasterCommand } from '../js/printer/escpos.js';
import { receiptBlocks, testBlocks } from '../js/printer/receipt.js';
import { DEFAULT_SETTINGS } from '../js/config/app.js';

const tx = {
  number: 'TRX-20261224-0001', createdAt: Date.parse('2026-12-24T09:15:00+07:00'), cashierName: 'Dewi', status: 'paid',
  customerName: 'Pelanggan dengan nama yang sangat panjang sekali',
  items: [{ name: 'Kopi susu gula aren ukuran besar “spesial”', price: 18000, qty: 2, discount: 1000 }],
  subtotal: 36000, discount: 1000, fee: 0, tax: 0, total: 35000, change: 15000,
  payments: [{ method: 'cash', amount: 50000 }], note: 'Tanpa gula', refunded: null,
};
const settings = { ...DEFAULT_SETTINGS, name: 'Toko Contoh', address: 'Jl. Melati No. 5, Kelurahan Sukamaju, Kota Bandung 40111' };

test('teks non-ASCII diubah agar bisa dicetak printer thermal', () => {
  assert.equal(ascii('Kopi “Susu” × é'), 'Kopi "Susu" x e');
});

test('pembungkusan baris tidak melebihi lebar', () => {
  for (const line of wrap('kata-yang-sangat-panjang-tanpa-spasi-sama-sekali dan sisanya', 10)) assert.ok(line.length <= 10);
  assert.deepEqual(pair('Total', 'Rp10.000', 20), ['Total       Rp10.000']);
});

for (const [paper, width] of [[58, 32], [80, 48]]) {
  test(`struk ${paper} mm muat ${width} kolom dan memuat total serta kembalian`, () => {
    const text = toText(receiptBlocks(tx, settings, null), width);
    for (const line of text.split('\n')) assert.ok(line.length <= width, `baris terlalu panjang: ${line}`);
    assert.match(text, /TOTAL +Rp35\.000/);
    assert.match(text, /Kembalian +Rp15\.000/);
    assert.ok(!text.includes('CETAK ULANG'));
    assert.match(toText(receiptBlocks(tx, settings, null, { reprint: true }), width), /CETAK ULANG/);
    for (const line of toText(testBlocks(settings, paper), width).split('\n')) assert.ok(line.length <= width);
  });
}

test('perintah ESC/POS: inisialisasi, potong kertas, dan salinan', () => {
  const one = encode(receiptBlocks(tx, settings, null), { width: 32 });
  assert.deepEqual([...one.slice(0, 2)], [0x1b, 0x40]);
  assert.deepEqual([...one.slice(-4)], [0x1d, 0x56, 66, 0]);
  assert.equal(encode(receiptBlocks(tx, settings, null), { width: 32, copies: 2 }).length, one.length * 2);
  assert.ok(!encode([], { cut: false }).includes(0x56));
});

test('logo diubah ke gambar 1-bit', () => {
  const px = new Uint8ClampedArray(8 * 4).fill(0);
  for (let i = 0; i < 8; i++) px[i * 4 + 3] = 255;
  assert.deepEqual(rasterCommand(px, 8, 1), [0x1d, 0x76, 0x30, 0, 1, 0, 1, 0, 0xff]);
});
