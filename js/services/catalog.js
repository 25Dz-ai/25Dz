// Produk, kategori, dan harga modal. Harga modal disimpan di productCosts (riwayat), tidak terbaca kasir.
import { db, collection, doc, getDocs, onSnapshot, writeBatch, arrayUnion } from '../core/firebase.js';
import { state, emit } from '../core/state.js';
import { track } from '../core/session.js';
import { commitWrite } from '../core/sync.js';
import { can } from '../core/permissions.js';
import { addAudit, addNotification, clean, me } from './audit.js';
import { newId } from '../lib/ids.js';
import { on } from '../core/state.js';
import { rupiah } from '../lib/format.js';
import { costAt } from '../lib/calc.js';
export { costAt };

let products = [], categories = [], ready = null;
on('session-end', () => { products = []; categories = []; ready = null; });

export function watchCatalog() {
  if (ready) return ready;
  const listen = (name, apply) => new Promise((resolve, reject) => {
    track(onSnapshot(collection(db, name), snap => {
      apply(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      resolve();
      emit('catalog', name);
    }, reject));
  });
  ready = Promise.all([
    listen('products', list => { products = list.sort((a, b) => a.name.localeCompare(b.name, 'id')); }),
    listen('categories', list => { categories = list.sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name, 'id')); }),
  ]).catch(e => { ready = null; throw e; });
  return ready;
}

export const allProducts = () => products.filter(p => !p.deletedAt);
export const branchProducts = (branchId = state.branchId) =>
  allProducts().filter(p => !p.branchIds?.length || p.branchIds.includes(branchId));
export const allCategories = () => categories;
export const categoryName = id => categories.find(c => c.id === id)?.name || 'Tanpa kategori';

export const stockKey = (productId, variantId) => (variantId ? `${productId}_${variantId}` : productId);

// Satu baris per barang yang bisa dijual (varian dihitung terpisah).
export function sellables(list = branchProducts()) {
  return list.flatMap(p => {
    const base = { productId: p.id, unit: p.unit, categoryId: p.categoryId, image: p.image, trackStock: p.trackStock !== false, minStock: p.minStock || 0, active: p.active !== false };
    if (!p.variants?.length) return [{ ...base, key: p.id, variantId: '', name: p.name, price: p.price, sku: p.sku, barcode: p.barcode }];
    return p.variants.map(v => ({ ...base, key: stockKey(p.id, v.id), variantId: v.id, name: `${p.name} (${v.name})`, price: v.price, sku: v.sku, barcode: v.barcode }));
  });
}

export async function loadCosts() {
  if (!(can('products', 'edit') || can('products', 'create') || can('reports', 'view') || can('dashboard', 'view') || can('purchases', 'create'))) return new Map();
  const snap = await getDocs(collection(db, 'productCosts'));
  return new Map(snap.docs.map(d => [d.id, d.data().h || []]));
}

export function findDuplicate(field, value, exceptId) {
  if (!value) return null;
  const v = String(value).toLowerCase();
  return allProducts().find(p => p.id !== exceptId && (String(p[field] || '').toLowerCase() === v || p.variants?.some(x => String(x[field] || '').toLowerCase() === v)));
}

// costs: {key: angka}. initialStock: {key: angka} hanya untuk produk baru.
// id dibuat pemanggil, karena key di costs dan initialStock memakai id itu.
export async function saveProduct(data, { existing = null, id = existing?.id || newId(), costs = {}, initialStock = {}, history = [] } = {}) {
  const now = Date.now();
  const batch = writeBatch(db);
  const product = clean({ ...data, nameLower: data.name.toLowerCase(), updatedAt: now, createdAt: existing?.createdAt || now, deletedAt: existing?.deletedAt || 0 });
  batch.set(doc(db, 'products', id), product);

  const changedCosts = Object.entries(costs).filter(([k, c]) => costAt(history, k) !== c);
  if (changedCosts.length) batch.set(doc(db, 'productCosts', id), { h: arrayUnion(...changedCosts.map(([k, c]) => ({ at: now, k, c }))) }, { merge: true });

  if (!existing && product.trackStock) {
    const lines = Object.entries(initialStock).filter(([, q]) => q > 0);
    for (const [key, qty] of lines) {
      const variantId = key.includes('_') ? key.split('_')[1] : '';
      batch.set(doc(db, 'branches', state.branchId, 'stock', key), { productId: id, variantId, qty, updatedAt: now }, { merge: true });
    }
    if (lines.length) {
      batch.set(doc(db, 'branches', state.branchId, 'movements', newId()), {
        type: 'initial', reason: 'Stok awal produk baru', ref: data.sku || '', userId: me().uid, userName: me().name, at: now,
        lines: lines.map(([key, qty]) => ({ key, productId: id, name: data.name, before: 0, after: qty, delta: qty })),
      });
    }
  }

  const priceOf = p => (p?.variants?.length ? p.variants.map(v => `${v.name}: ${rupiah(v.price)}`).join(', ') : rupiah(p?.price));
  if (existing && priceOf(existing) !== priceOf(product)) {
    addAudit(batch, 'Perubahan harga', data.name, { harga: priceOf(existing) }, { harga: priceOf(product) });
    addNotification(batch, state.branchId, 'price', `Harga ${data.name} berubah`, `${priceOf(existing)} menjadi ${priceOf(product)}`);
  }
  addAudit(batch, existing ? 'Edit produk' : 'Tambah produk', data.name, existing, product);
  const res = await commitWrite(batch.commit());
  return { id, ...res };
}

export async function setProductActive(p, active) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'products', p.id), { active, updatedAt: Date.now() });
  addAudit(batch, 'Edit produk', `${p.name}: ${active ? 'diaktifkan' : 'dinonaktifkan'}`, { active: p.active }, { active });
  return commitWrite(batch.commit());
}

export async function removeProduct(p) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'products', p.id), { deletedAt: Date.now(), active: false, updatedAt: Date.now() });
  addAudit(batch, 'Hapus produk', p.name, p, null);
  return commitWrite(batch.commit());
}

export async function saveCategory(data, existing) {
  const id = existing?.id || newId();
  const batch = writeBatch(db);
  batch.set(doc(db, 'categories', id), clean({ ...data, updatedAt: Date.now() }));
  addAudit(batch, existing ? 'Edit kategori' : 'Tambah kategori', data.name, existing, data);
  const res = await commitWrite(batch.commit());
  return { id, ...res };
}

export async function removeCategory(c) {
  if (allProducts().some(p => p.categoryId === c.id)) throw new Error('Kategori masih dipakai produk. Pindahkan produknya atau nonaktifkan kategori ini.');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'categories', c.id));
  addAudit(batch, 'Hapus kategori', c.name, c, null);
  return commitWrite(batch.commit());
}
