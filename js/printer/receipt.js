// Isi struk. Satu model blok dipakai untuk pratinjau, dialog cetak, dan ESC/POS.
import { rupiah, fmtDate, fmtTime, num } from '../lib/format.js';
import { lineNet } from '../lib/calc.js';
import { PAY_METHODS } from '../config/app.js';

export function receiptBlocks(tx, settings, branchInfo, { reprint = false } = {}) {
  const r = settings.receipt || {};
  const c = v => ({ type: 'text', value: v, align: 'center' });
  const blocks = [{ type: 'text', value: settings.name, align: 'center', bold: true }];
  const address = branchInfo?.address || settings.address;
  const phone = branchInfo?.phone || settings.phone;
  if (address) blocks.push(c(address));
  if (phone) blocks.push(c(`Telp ${phone}`));
  if (settings.extraInfo) blocks.push(c(settings.extraInfo));
  if (r.header) blocks.push(c(r.header));
  if (r.showHours && settings.hours?.open && settings.hours?.close) blocks.push(c(`Buka ${settings.hours.open} sampai ${settings.hours.close}`));
  blocks.push({ type: 'hr', char: '=' });
  if (reprint) blocks.push({ ...c('CETAK ULANG'), bold: true });
  if (tx.status === 'pending') blocks.push({ ...c('BELUM DIBAYAR'), bold: true });
  if (tx.status === 'cancelled') blocks.push({ ...c('DIBATALKAN'), bold: true });
  blocks.push({ type: 'text', value: `No: ${tx.number}` });
  blocks.push({ type: 'text', value: `Tanggal: ${fmtDate(tx.createdAt)} ${fmtTime(tx.createdAt)}` });
  blocks.push({ type: 'text', value: `Kasir: ${tx.cashierName}` });
  if (tx.customerName) blocks.push({ type: 'text', value: `Pelanggan: ${tx.customerName}` });
  if (branchInfo?.name) blocks.push({ type: 'text', value: `Cabang: ${branchInfo.name}` });
  blocks.push({ type: 'hr' });
  for (const i of tx.items) {
    blocks.push({ type: 'text', value: i.name });
    blocks.push({ type: 'pair', left: `${num(i.qty)} x ${rupiah(i.price)}`, right: rupiah(lineNet(i) + (i.discount || 0)) });
    if (i.discount) blocks.push({ type: 'pair', left: '  Diskon barang', right: `-${rupiah(i.discount)}` });
  }
  blocks.push({ type: 'hr' });
  blocks.push({ type: 'pair', left: 'Subtotal', right: rupiah(tx.subtotal) });
  if (tx.discount) blocks.push({ type: 'pair', left: 'Diskon', right: `-${rupiah(tx.discount)}` });
  if (tx.fee) blocks.push({ type: 'pair', left: 'Biaya tambahan', right: rupiah(tx.fee) });
  if (tx.tax) blocks.push({ type: 'pair', left: `${settings.tax?.name || 'Pajak'} ${num(tx.taxRate)}%${tx.taxInclusive ? ' (termasuk)' : ''}`, right: rupiah(tx.tax) });
  blocks.push({ type: 'pair', left: 'TOTAL', right: rupiah(tx.total), bold: true });
  for (const p of tx.payments || []) blocks.push({ type: 'pair', left: PAY_METHODS[p.method] || p.method, right: rupiah(p.amount) });
  if (tx.status !== 'pending') blocks.push({ type: 'pair', left: 'Kembalian', right: rupiah(tx.change) });
  if (tx.refunded?.amount) blocks.push({ type: 'pair', left: 'Sudah direfund', right: rupiah(tx.refunded.amount) });
  if (tx.pointsEarned) blocks.push({ type: 'text', value: `Poin didapat: ${tx.pointsEarned}` });
  if (tx.note) blocks.push({ type: 'text', value: `Catatan: ${tx.note}` });
  blocks.push({ type: 'gap' });
  for (const line of [r.thanks, r.returnInfo, r.footer]) if (line) blocks.push(c(line));
  return blocks;
}

export const testBlocks = (settings, paper) => [
  { type: 'text', value: settings.name, align: 'center', bold: true },
  { type: 'text', value: `Tes printer ${paper} mm`, align: 'center' },
  { type: 'hr' },
  { type: 'pair', left: 'Rata kiri', right: 'Rata kanan' },
  { type: 'pair', left: 'Contoh harga', right: rupiah(10000) },
  { type: 'text', value: '1234567890 ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
  { type: 'hr' },
  { type: 'text', value: 'Printer siap dipakai.', align: 'center' },
];
