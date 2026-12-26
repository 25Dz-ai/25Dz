// Pengaturan printer tersimpan per perangkat. Dialog cetak browser selalu tersedia sebagai cadangan.
import { html } from '../lib/dom.js';
import { state } from '../core/state.js';
import { openModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { printContent } from '../ui/print.js';
import { COLS, DOTS, encode, toText, rasterCommand } from './escpos.js';
import { receiptBlocks, testBlocks } from './receipt.js';
import { send } from './transports.js';

const KEY = 'pos.printer';
export const METHODS = {
  browser: 'Dialog cetak browser',
  rawbt: 'RawBT (Android: Bluetooth, USB, WiFi)',
  bluetooth: 'Bluetooth LE langsung',
  usb: 'USB langsung (WebUSB)',
  serial: 'Port serial (Web Serial)',
  network: 'Printer LAN/WiFi lewat print bridge',
};
const DEFAULTS = { method: 'browser', paper: 58, autoPrint: false, copies: 1, cut: true, logo: true, baud: 9600, netPort: 9100, bridgeUrl: 'http://127.0.0.1:9101' };

export const printerConfig = () => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { ...DEFAULTS }; }
};
export const savePrinterConfig = patch => localStorage.setItem(KEY, JSON.stringify({ ...printerConfig(), ...patch }));

async function logoRaster(dataUrl, paper) {
  if (!dataUrl) return null;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const width = Math.min(Math.round(DOTS[paper] * 0.5), img.width) & ~7;
  const height = Math.round(img.height * width / img.width);
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, width, height);
  return rasterCommand(g.getImageData(0, 0, width, height).data, width, height);
}

function printWithDialog(blocks, cfg, logo) {
  const copy = html`<div class="paper paper-${cfg.paper}">
    ${logo && html`<img src="${logo}" alt="">`}
    <pre>${toText(blocks, COLS[cfg.paper])}</pre>
  </div>`;
  return printContent(html`${Array.from({ length: cfg.copies || 1 }, () => copy)}`, { margin: '0' });
}

export async function printBlocks(blocks, { logo = state.settings?.logo } = {}) {
  const cfg = printerConfig();
  const useLogo = cfg.logo ? logo : '';
  if (cfg.method === 'browser') return printWithDialog(blocks, cfg, useLogo);
  const raster = await logoRaster(useLogo, cfg.paper).catch(() => null);
  const bytes = encode(blocks, { width: COLS[cfg.paper], cut: cfg.cut, copies: cfg.copies, raster });
  return send(cfg.method, bytes, cfg);
}

const branchOf = tx => state.branches.find(b => b.id === tx.branchId);

export function receiptPreview(tx, opts) {
  const cfg = printerConfig();
  return html`<div class="paper paper-${cfg.paper} paper-preview">
    ${cfg.logo && state.settings.logo && html`<img src="${state.settings.logo}" alt="Logo toko">`}
    <pre>${toText(receiptBlocks(tx, state.settings, branchOf(tx), opts), COLS[cfg.paper])}</pre>
  </div>`;
}

// Cetak struk. Kalau printer gagal, tawarkan dialog cetak browser.
export async function printReceipt(tx, opts = {}) {
  const blocks = receiptBlocks(tx, state.settings, branchOf(tx), opts);
  try {
    await printBlocks(blocks);
    return true;
  } catch (err) {
    if (err.name === 'NotFoundError') { toast('Pemilihan printer dibatalkan.', 'error'); return false; }
    console.error(err);
    const m = openModal({
      title: 'Printer gagal', size: 'sm',
      body: html`<p>${err.message}</p>`,
      footer: html`<button type="button" class="btn" data-close>Tutup</button><button type="button" class="btn btn-primary" data-fallback>Cetak lewat browser</button>`,
      onMount: (el, close) => el.querySelector('[data-fallback]').addEventListener('click', () => {
        close();
        const cfg = printerConfig();
        printWithDialog(blocks, cfg, cfg.logo ? state.settings.logo : '');
      }),
    });
    await m.result;
    return false;
  }
}

export const testPrint = () => printBlocks(testBlocks(state.settings, printerConfig().paper));
