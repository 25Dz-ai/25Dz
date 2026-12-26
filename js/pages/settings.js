// Pengaturan toko, disimpan per bagian. Backup dan pemulihan khusus Super Admin.
import { html, render, $, $$, download } from '../lib/dom.js';
import { state } from '../core/state.js';
import { can, isSuper } from '../core/permissions.js';
import { saveSettings } from '../services/admin.js';
import { exportBackup, readBackup, restoreBackup } from '../services/backup.js';
import { TIMEZONES } from '../config/app.js';
import { fmtDateTime, dateKey } from '../lib/format.js';
import { fieldHtml, readForm, validate, showErrors, bindImages } from '../ui/form.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { errorText } from '../ui/states.js';
import { icon } from '../ui/icons.js';

const SECTIONS = [
  ['profil', 'Profil toko', [
    { name: 'name', label: 'Nama toko', required: true, maxlength: 60 },
    { name: 'phone', label: 'Telepon', type: 'tel' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'extraInfo', label: 'Info tambahan di struk', maxlength: 80 },
    { name: 'address', label: 'Alamat', type: 'textarea', wide: true, maxlength: 200 },
    { name: 'logo', label: 'Logo toko (tercetak di struk)', type: 'image', wide: true, imageMax: 320, imageChars: 40000 },
  ]],
  ['transaksi', 'Transaksi dan sesi', [
    { name: 'txTemplate', label: 'Format nomor transaksi', required: true, maxlength: 40, help: '{TGL} tanggal, {URUT} nomor urut, {CABANG} kode cabang' },
    { name: 'timezone', label: 'Zona waktu', type: 'select', options: Object.entries(TIMEZONES) },
    { name: 'sessionIdleMinutes', label: 'Keluar otomatis setelah diam (menit)', type: 'number', required: true, min: 5, max: 1440 },
    { type: 'custom', render: () => html`<span>Mata uang</span><p class="static-value">Rupiah (IDR)</p>` },
    { name: 'hours.open', label: 'Jam buka', type: 'time' },
    { name: 'hours.close', label: 'Jam tutup', type: 'time' },
    { name: 'requireShift', label: 'Kasir harus membuka shift sebelum berjualan', type: 'checkbox' },
  ]],
  ['harga', 'Pajak, diskon, dan poin', [
    { name: 'tax.enabled', label: 'Kenakan pajak', type: 'checkbox' },
    { name: 'tax.name', label: 'Nama pajak', maxlength: 20 },
    { name: 'tax.rate', label: 'Tarif pajak (%)', type: 'number', min: 0, max: 100 },
    { name: 'tax.inclusive', label: 'Harga jual sudah termasuk pajak', type: 'checkbox' },
    { name: 'discount.maxCashierPercent', label: 'Batas diskon tanpa persetujuan (%)', type: 'number', min: 0, max: 100 },
    { name: 'member.silver', label: 'Diskon member Silver (%)', type: 'number', min: 0, max: 100 },
    { name: 'member.gold', label: 'Diskon member Gold (%)', type: 'number', min: 0, max: 100 },
    { name: 'loyalty.enabled', label: 'Aktifkan poin belanja', type: 'checkbox' },
    { name: 'loyalty.spendPerPoint', label: 'Belanja per 1 poin (Rp)', type: 'money', min: 1 },
    { name: 'loyalty.pointValue', label: 'Nilai 1 poin saat ditukar (Rp)', type: 'money', min: 0 },
  ]],
  ['struk', 'Struk', [
    { name: 'receipt.header', label: 'Teks di bawah alamat', maxlength: 100 },
    { name: 'receipt.thanks', label: 'Ucapan terima kasih', maxlength: 100 },
    { name: 'receipt.footer', label: 'Pesan penutup', maxlength: 100 },
    { name: 'receipt.returnInfo', label: 'Informasi retur', type: 'textarea', wide: true, maxlength: 200 },
    { name: 'receipt.showHours', label: 'Cetak jam buka di struk', type: 'checkbox' },
  ]],
  ['notif', 'Notifikasi dan pengingat', [
    { name: 'notifySales', label: 'Catat notifikasi setiap transaksi berhasil', type: 'checkbox' },
    { name: 'backupReminderDays', label: 'Ingatkan backup setelah berapa hari (0 = tidak)', type: 'number', min: 0, max: 365 },
  ]],
];

const get = path => path.split('.').reduce((o, k) => o?.[k], state.settings);
const unflatten = data => Object.entries(data).reduce((out, [path, value]) => {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => (o[k] ||= {}), out)[last] = value;
  return out;
}, {});

export default async function settings(root) {
  const editable = can('settings', 'edit');
  const lastBackup = () => {
    const t = Number(localStorage.getItem('pos.lastBackup'));
    return t ? `Backup terakhir di perangkat ini: ${fmtDateTime(t)}` : 'Belum pernah backup di perangkat ini.';
  };

  render(root, html`
    ${!editable && html`<p class="notice">Role Anda hanya bisa melihat pengaturan.</p>`}
    ${SECTIONS.map(([id, title, fields]) => html`<section class="panel"><h2>${title}</h2>
      <form class="form-grid" data-section="${id}" novalidate>
        <p class="form-error" role="alert" hidden></p>
        ${fields.map(f => fieldHtml({ ...f, disabled: !editable }, f.name && get(f.name)))}
        ${editable && html`<div class="form-actions field-wide"><button type="submit" class="btn btn-primary">Simpan ${title.toLowerCase()}</button></div>`}
      </form></section>`)}
    ${isSuper() && html`<section class="panel"><h2>Backup data</h2>
      <p>Unduh seluruh data toko sebagai file JSON. Simpan di tempat aman karena berisi data pelanggan dan harga modal.</p>
      <p class="muted" data-last>${lastBackup()}</p>
      <button type="button" class="btn btn-primary" data-backup>${icon('download', 18)}Unduh backup</button>
      <label class="field"><span>Pulihkan dari file backup</span><input type="file" accept=".json,application/json" data-restore></label>
      <p class="muted" data-progress role="status"></p>
    </section>`}`);

  for (const form of $$('[data-section]', root)) {
    const [, title, fields] = SECTIONS.find(s => s[0] === form.dataset.section);
    const images = Object.fromEntries(fields.filter(f => f.type === 'image').map(f => [f.name, get(f.name) || '']));
    bindImages(form, images, fields);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const data = readForm(form, fields, images);
      const errors = validate(fields, data);
      if (data['loyalty.enabled'] && !(data['loyalty.pointValue'] >= 1)) errors['loyalty.pointValue'] = 'Isi minimal 1 kalau poin diaktifkan';
      showErrors(form, errors);
      const box = $('.form-error', form);
      box.hidden = true;
      if (Object.keys(errors).length) return;
      const btn = $('[type="submit"]', form);
      btn.disabled = true;
      try {
        const res = await saveSettings(unflatten(data), state.settings, title);
        toast(res.queued ? 'Tersimpan di perangkat, dikirim saat online.' : `${title} disimpan.`);
      } catch (err) {
        box.textContent = errorText(err);
        box.hidden = false;
      }
      btn.disabled = false;
    });
  }

  const progress = text => { const el = $('[data-progress]', root); if (el) el.textContent = text; };
  $('[data-backup]', root)?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const backup = await exportBackup(path => progress(`Membaca ${path}`));
      download(`smartpos-backup-${dateKey()}.json`, new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      progress(`Backup selesai, ${Object.keys(backup.data).length} dokumen.`);
      $('[data-last]', root).textContent = lastBackup();
    } catch (err) {
      console.error(err);
      progress('');
      toast(errorText(err), 'error');
    }
    btn.disabled = false;
  });

  $('[data-restore]', root)?.addEventListener('change', async e => {
    const input = e.target;
    const file = input.files[0];
    if (!file) return;
    try {
      const { entries, exportedAt } = readBackup(await file.text());
      const ok = await confirmDialog({
        title: 'Pulihkan data?',
        message: `Backup tanggal ${fmtDateTime(Date.parse(exportedAt))} berisi ${entries.length} dokumen. Dokumen dengan ID sama akan ditimpa, data yang dibuat sesudahnya tidak dihapus.`,
        danger: true, confirmText: 'Pulihkan', typeToConfirm: 'PULIHKAN',
      });
      if (ok) {
        await restoreBackup(entries, (done, total) => progress(`Memulihkan ${done} dari ${total} dokumen`));
        progress('Pemulihan selesai.');
        toast('Data dipulihkan.');
      }
    } catch (err) {
      console.error(err);
      toast(errorText(err), 'error');
    }
    input.value = '';
  });
}
