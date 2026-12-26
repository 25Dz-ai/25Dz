// Form deklaratif dengan validasi, dipakai semua modul CRUD.
import { html, $, $$, raw } from '../lib/dom.js';
import { openModal } from './modal.js';
import { errorText } from './states.js';
import { imageToDataUrl } from '../lib/image.js';

const control = (f, v) => {
  const id = `f-${f.name}`;
  const req = f.required ? raw('required') : '';
  const common = html`id="${id}" name="${f.name}" ${req} ${f.disabled && raw('disabled')}`;
  if (f.type === 'select') {
    return html`<select ${common}>${f.options.map(([val, label]) => html`<option value="${val}" ${String(val) === String(v ?? '') && raw('selected')}>${label}</option>`)}</select>`;
  }
  if (f.type === 'textarea') return html`<textarea ${common} rows="3" maxlength="${f.maxlength || 500}">${v ?? ''}</textarea>`;
  if (f.type === 'checks') {
    const set = new Set(v || []);
    return html`<div class="checks" id="${id}" role="group" aria-label="${f.label}">${f.options.map(([val, label]) => html`<label class="check"><input type="checkbox" name="${f.name}" value="${val}" ${set.has(val) && raw('checked')}> ${label}</label>`)}</div>`;
  }
  if (f.type === 'image') {
    return html`<div class="image-field">
      <img data-preview="${f.name}" alt="Pratinjau ${f.label}" ${v ? raw(`src="${v}"`) : raw('hidden')}>
      <input type="file" accept="image/*" id="${id}" aria-label="${f.label}" data-image="${f.name}" ${f.disabled && raw('disabled')}>
      <button type="button" class="btn btn-sm" data-clear="${f.name}" ${(!v || f.disabled) && raw('hidden')}>Hapus gambar</button>
    </div>`;
  }
  const type = f.type === 'money' || f.type === 'number' ? 'number' : f.type || 'text';
  return html`<input ${common} type="${type}" value="${v ?? ''}"
    ${type === 'number' && raw(`inputmode="decimal" step="${f.step || 'any'}" min="${f.min ?? 0}"${f.max != null ? ` max="${f.max}"` : ''}`)}
    ${f.placeholder && raw(`placeholder="${String(f.placeholder).replace(/"/g, '&quot;')}"`)}
    ${raw(`autocomplete="${f.autocomplete || (type === 'password' ? 'new-password' : 'off')}"`)}>`;
};

export const fieldHtml = (f, v) => {
  if (f.type === 'heading') return html`<h3 class="form-heading">${f.label}</h3>`;
  if (f.type === 'custom') return html`<div class="field field-wide">${f.render()}</div>`;
  if (f.type === 'checkbox') {
    return html`<div class="field field-wide"><label class="check"><input type="checkbox" id="f-${f.name}" name="${f.name}" ${v && raw('checked')} ${f.disabled && raw('disabled')}> ${f.label}</label>${f.help && html`<small>${f.help}</small>`}<small class="field-error" data-error="${f.name}"></small></div>`;
  }
  const tag = f.type === 'checks' || f.type === 'image' ? 'div' : 'label';
  return html`<${raw(tag)} class="field ${f.wide && 'field-wide'}">
    <span>${f.label}${f.required && html` <em aria-hidden="true">*</em>`}</span>
    ${control(f, v)}
    ${f.help && html`<small>${f.help}</small>`}
    <small class="field-error" data-error="${f.name}"></small>
  </${raw(tag)}>`;
};

export function readForm(root, fields, images) {
  const out = {};
  for (const f of fields) {
    if (!f.name || f.type === 'custom' || f.type === 'heading') continue;
    if (f.type === 'image') { out[f.name] = images[f.name] || ''; continue; }
    if (f.type === 'checks') { out[f.name] = $$(`input[name="${f.name}"]:checked`, root).map(i => i.value); continue; }
    const el = $(`[name="${f.name}"]`, root);
    if (!el) continue;
    if (f.type === 'checkbox') out[f.name] = el.checked;
    else if (f.type === 'number' || f.type === 'money') out[f.name] = el.value === '' ? (f.emptyValue ?? 0) : Number(el.value);
    else out[f.name] = f.type === 'password' ? el.value : el.value.trim();
  }
  return out;
}

export function validate(fields, values) {
  const errors = {};
  for (const f of fields) {
    if (!f.name) continue;
    const v = values[f.name];
    if (f.required && (v === '' || v === undefined || (Array.isArray(v) && !v.length))) errors[f.name] = 'Wajib diisi';
    else if ((f.type === 'number' || f.type === 'money') && (!Number.isFinite(v) || v < (f.min ?? 0))) errors[f.name] = `Minimal ${f.min ?? 0}`;
    else if (f.max != null && Number(v) > f.max) errors[f.name] = `Maksimal ${f.max}`;
    else if (f.type === 'email' && v && !/^\S+@\S+\.\S+$/.test(v)) errors[f.name] = 'Format email tidak valid';
    else if (f.pattern && v && !f.pattern.test(v)) errors[f.name] = f.patternText || 'Format tidak valid';
    else if (f.minlength && v && v.length < f.minlength) errors[f.name] = `Minimal ${f.minlength} karakter`;
  }
  return errors;
}

export function bindImages(root, images, fields) {
  for (const input of $$('[data-image]', root)) {
    input.addEventListener('change', async () => {
      const name = input.dataset.image;
      const f = fields.find(x => x.name === name);
      const errEl = $(`[data-error="${name}"]`, root);
      try {
        images[name] = await imageToDataUrl(input.files[0], { max: f.imageMax || 320, maxChars: f.imageChars || 40000 });
        const img = $(`[data-preview="${name}"]`, root);
        img.src = images[name]; img.hidden = false;
        $(`[data-clear="${name}"]`, root).hidden = false;
        errEl.textContent = '';
      } catch (e) { errEl.textContent = e.message; }
    });
  }
  for (const btn of $$('[data-clear]', root)) {
    btn.addEventListener('click', () => {
      const name = btn.dataset.clear;
      images[name] = '';
      $(`[data-preview="${name}"]`, root).hidden = true;
      $(`[data-image="${name}"]`, root).value = '';
      btn.hidden = true;
    });
  }
}

export function showErrors(root, errors) {
  for (const el of $$('[data-error]', root)) {
    const msg = errors[el.dataset.error] || '';
    el.textContent = msg;
    const input = $(`[name="${el.dataset.error}"]`, root);
    if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }
  const first = Object.keys(errors)[0];
  if (first) $(`[name="${first}"]`, root)?.focus();
}

export function formModal({ title, fields, values = {}, submitText = 'Simpan', size = 'md', onSubmit, onMount }) {
  const images = Object.fromEntries(fields.filter(f => f.type === 'image').map(f => [f.name, values[f.name] || '']));
  const m = openModal({
    title, size,
    body: html`<form id="modal-form" class="form-grid" novalidate>
      <p class="form-error" role="alert" hidden></p>
      ${fields.map(f => fieldHtml(f, values[f.name]))}
    </form>`,
    footer: html`<button type="button" class="btn" data-close>Batal</button>
      <button type="submit" form="modal-form" class="btn btn-primary">${submitText}</button>`,
    onMount: (el, close) => {
      const form = $('#modal-form', el);
      bindImages(form, images, fields);
      onMount?.(form, close);
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const data = readForm(form, fields, images);
        const errors = validate(fields, data);
        showErrors(form, errors);
        const box = $('.form-error', form);
        box.hidden = true;
        if (Object.keys(errors).length) return;
        const btn = $('[type="submit"]', el);
        btn.disabled = true;
        try {
          const res = await onSubmit(data, form);
          if (res?.errors) showErrors(form, res.errors);
          else close(data);
        } catch (err) {
          console.error(err);
          box.textContent = errorText(err);
          box.hidden = false;
          box.scrollIntoView({ block: 'nearest' });
        } finally { btn.disabled = false; }
      });
      $('input:not([type=file]):not([disabled]), select', form)?.focus();
    },
  });
  return m.result;
}
