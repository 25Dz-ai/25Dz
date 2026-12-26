// Layar masuk, lupa password, dan setup Super Admin pertama.
import { html, render, $ } from '../lib/dom.js';
import { login, forgotPassword, needsSetup, setupStore, USERNAME_RE } from '../services/auth.js';
import { fieldHtml, readForm, validate, showErrors, formModal } from '../ui/form.js';
import { errorText, loading } from '../ui/states.js';
import { toast } from '../ui/toast.js';
import { APP_NAME } from '../config/app.js';

let attempts = 0, lockedUntil = 0;

function authForm(root, { intro, fields, submit, extra = '', notice = '', onSubmit }) {
  render(root, html`<main class="auth"><div class="auth-card">
    <h1>${APP_NAME}</h1>
    <p class="auth-intro">${intro}</p>
    ${notice && html`<p class="notice" role="status">${notice}</p>`}
    <form novalidate>
      <p class="form-error" role="alert" hidden></p>
      ${fields.map(f => fieldHtml(f, f.value))}
      <button type="submit" class="btn btn-primary btn-block">${submit}</button>
    </form>
    ${extra}
  </div></main>`);
  const form = $('form', root);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const data = readForm(form, fields, {});
    const errors = validate(fields, data);
    showErrors(form, errors);
    const box = $('.form-error', form);
    box.hidden = true;
    if (Object.keys(errors).length) return;
    const btn = $('[type="submit"]', form);
    btn.disabled = true;
    try { await onSubmit(data, form); }
    catch (err) {
      console.error(err);
      box.textContent = errorText(err);
      box.hidden = false;
    } finally { btn.disabled = false; }
  });
  $('input', form)?.focus();
}

function showLogin(root, reason) {
  authForm(root, {
    intro: 'Masuk untuk mulai bertugas.',
    notice: reason,
    fields: [
      { name: 'identifier', label: 'Email atau username', required: true, autocomplete: 'username' },
      { name: 'password', label: 'Password', type: 'password', required: true, autocomplete: 'current-password' },
      { name: 'remember', label: 'Ingat saya di perangkat ini', type: 'checkbox' },
    ],
    submit: 'Masuk',
    extra: html`<button type="button" class="btn-link" data-forgot>Lupa password</button>`,
    onSubmit: async d => {
      if (Date.now() < lockedUntil) throw new Error(`Terlalu banyak percobaan. Coba lagi ${Math.ceil((lockedUntil - Date.now()) / 1000)} detik lagi.`);
      try {
        await login(d.identifier, d.password, d.remember);
        attempts = 0;
      } catch (err) {
        if (++attempts >= 5) { lockedUntil = Date.now() + 60000; attempts = 0; }
        throw err;
      }
    },
  });
  $('[data-forgot]', root).addEventListener('click', () => formModal({
    title: 'Reset password',
    size: 'sm',
    fields: [{ name: 'identifier', label: 'Email atau username', required: true, wide: true, help: 'Tautan reset dikirim ke email akun.' }],
    values: { identifier: $('[name="identifier"]', root).value },
    submitText: 'Kirim tautan',
    onSubmit: async d => {
      await forgotPassword(d.identifier);
      toast('Kalau akun terdaftar, tautan reset sudah dikirim ke emailnya.');
    },
  }));
}

function showSetup(root) {
  authForm(root, {
    intro: 'Toko belum disiapkan. Buat akun Super Admin pertama.',
    fields: [
      { name: 'storeName', label: 'Nama toko', required: true },
      { name: 'name', label: 'Nama Anda', required: true, autocomplete: 'name' },
      { name: 'username', label: 'Username', required: true, pattern: USERNAME_RE, patternText: 'Gunakan 3-30 huruf kecil, angka, titik, garis' },
      { name: 'email', label: 'Email', type: 'email', required: true, autocomplete: 'email', help: 'Harus sama dengan email di firestore.rules.' },
      { name: 'password', label: 'Password', type: 'password', required: true, minlength: 8 },
      { name: 'confirm', label: 'Ulangi password', type: 'password', required: true },
    ],
    submit: 'Buat toko',
    onSubmit: async (d, form) => {
      if (d.password !== d.confirm) return showErrors(form, { confirm: 'Password tidak sama' });
      await setupStore({ ...d, username: d.username.toLowerCase() });
    },
  });
}

export async function showAuth(root, reason = '') {
  render(root, loading('Menghubungi server'));
  let setup = false;
  try { setup = await needsSetup(); }
  catch (e) { console.warn('Status setup tidak terbaca', e.code); }
  (setup ? showSetup : showLogin)(root, reason);
}
