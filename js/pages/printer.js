// Pengaturan printer untuk perangkat ini, berikut tes cetak.
import { html, render, $, raw } from '../lib/dom.js';
import { state } from '../core/state.js';
import { can } from '../core/permissions.js';
import { METHODS, printerConfig, savePrinterConfig, testPrint } from '../printer/index.js';
import { support, pickUsb, pickSerial, pickBluetooth } from '../printer/transports.js';
import { COLS, toText } from '../printer/escpos.js';
import { testBlocks } from '../printer/receipt.js';
import { toast } from '../ui/toast.js';
import { errorText } from '../ui/states.js';

const NUMERIC = new Set(['paper', 'copies', 'baud', 'netPort']);
const BAUDS = [9600, 19200, 38400, 57600, 115200];

export default async function printer(root) {
  let cfg = printerConfig();
  render(root, html`<p class="notice">Tidak semua printer thermal cocok dengan semua cara. Kalau satu cara gagal, coba cara lain atau pakai dialog cetak browser.</p>
    <div class="two-col">
      <section class="panel"><h2>Pengaturan perangkat ini</h2>
        <form class="form-grid" data-cfg novalidate>
          <fieldset class="field-wide radios"><legend>Cara cetak</legend>${Object.entries(METHODS).map(([k, l]) => html`<label class="check">
            <input type="radio" name="method" value="${k}" ${cfg.method === k && raw('checked')} ${!support[k]() && raw('disabled')}>
            <span>${l}${!support[k]() && ' (tidak didukung di browser ini)'}</span></label>`)}</fieldset>
          <label class="field"><span>Lebar kertas</span><select name="paper"><option value="58">58 mm</option><option value="80">80 mm</option></select></label>
          <label class="field"><span>Jumlah salinan</span><input name="copies" type="number" min="1" max="3" step="1"></label>
          <label class="check"><input type="checkbox" name="autoPrint"> Cetak otomatis setelah pembayaran</label>
          <label class="check"><input type="checkbox" name="logo"> Cetak logo toko</label>
          <label class="check field-wide"><input type="checkbox" name="cut"> Potong kertas otomatis (printer yang punya pemotong)</label>
          <div class="field-wide" data-method></div>
        </form>
        <button type="button" class="btn btn-primary" data-test>Tes cetak</button>
      </section>
      <section class="panel"><h2>Pratinjau tes</h2><div data-preview></div>
        ${can('settings', 'view') && html`<p class="muted">Teks header dan footer struk diatur di halaman Pengaturan.</p><a class="btn" href="#/settings">Buka Pengaturan</a>`}
      </section>
    </div>`);
  const form = $('[data-cfg]', root);

  function fill() {
    for (const el of form.elements) {
      if (!el.name || el.type === 'radio') continue;
      if (el.type === 'checkbox') el.checked = !!cfg[el.name];
      else el.value = cfg[el.name] ?? '';
    }
  }

  function drawMethod() {
    const m = cfg.method;
    render($('[data-method]', root), m === 'usb'
      ? html`<p>${cfg.usb ? `Printer terpilih: ${cfg.usb.name}` : 'Belum ada printer dipilih.'}</p><button type="button" class="btn" data-pick="usb">Pilih printer USB</button>`
      : m === 'serial'
        ? html`<label class="field"><span>Kecepatan (baud)</span><select name="baud">${BAUDS.map(b => html`<option value="${b}">${b}</option>`)}</select></label><button type="button" class="btn" data-pick="serial">Pilih port</button>`
        : m === 'bluetooth'
          ? html`<p>Hanya printer Bluetooth LE. Sambungkan lagi setiap kali halaman dimuat ulang.</p><button type="button" class="btn" data-pick="bluetooth">Sambungkan printer</button>`
          : m === 'rawbt'
            ? html`<p>Pasang aplikasi RawBT di ponsel Android, sambungkan printer di dalam RawBT, lalu tekan Tes cetak.</p>`
            : m === 'network'
              ? html`<div class="form-grid">
                  <label class="field"><span>Alamat IP printer</span><input name="netHost" inputmode="decimal" placeholder="192.168.1.50"></label>
                  <label class="field"><span>Port</span><input name="netPort" type="number" min="9100" max="9109"></label>
                  <label class="field field-wide"><span>Alamat print bridge</span><input name="bridgeUrl" type="url"></label>
                </div><p class="muted">Browser tidak bisa tersambung langsung ke printer jaringan. Jalankan <code>tools/print-bridge.py</code> di perangkat ini.</p>`
              : html`<p class="muted">Muncul dialog cetak bawaan. Pilih printer dan ukuran kertas di dialog itu.</p>`);
    fill();
  }

  function drawPreview() {
    render($('[data-preview]', root), html`<div class="paper paper-${cfg.paper} paper-preview">
      ${cfg.logo && state.settings.logo && html`<img src="${state.settings.logo}" alt="Logo toko">`}
      <pre>${toText(testBlocks(state.settings, cfg.paper), COLS[cfg.paper])}</pre></div>`);
  }

  form.addEventListener('submit', e => e.preventDefault());
  form.addEventListener('change', e => {
    const t = e.target;
    if (!t.name) return;
    let value = t.type === 'checkbox' ? t.checked : NUMERIC.has(t.name) ? Number(t.value) : t.value.trim();
    if (t.name === 'copies') value = Math.min(3, Math.max(1, Math.round(value) || 1));
    savePrinterConfig({ [t.name]: value });
    cfg = printerConfig();
    if (t.name === 'method') drawMethod(); else fill();
    drawPreview();
    toast('Pengaturan printer disimpan di perangkat ini.');
  });

  form.addEventListener('click', async e => {
    const kind = e.target.closest('[data-pick]')?.dataset.pick;
    if (!kind) return;
    try {
      const device = await { usb: pickUsb, serial: pickSerial, bluetooth: pickBluetooth }[kind]();
      if (kind === 'usb') savePrinterConfig({ usb: device });
      cfg = printerConfig();
      drawMethod();
      toast(`${device.name} dipilih.`);
    } catch (err) {
      toast(err.name === 'NotFoundError' ? 'Pemilihan printer dibatalkan.' : errorText(err), 'error');
    }
  });

  $('[data-test]', root).addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await testPrint();
      if (cfg.method !== 'browser') toast('Data tes sudah dikirim. Periksa hasil cetaknya.');
    } catch (err) {
      toast(err.name === 'NotFoundError' ? 'Pemilihan printer dibatalkan.' : errorText(err), 'error');
    }
    btn.disabled = false;
  });

  drawMethod();
  drawPreview();
}
