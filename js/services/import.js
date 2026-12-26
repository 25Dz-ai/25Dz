// Impor produk dari CSV/Excel: baca baris, validasi, lalu tulis per kelompok.
import { db, doc, writeBatch, arrayUnion } from '../core/firebase.js';
import { state } from '../core/state.js';
import { addAudit, clean, me } from './audit.js';
import { allProducts, allCategories } from './catalog.js';
import { requireOnline } from './stock.js';
import { parseImport } from '../lib/product-import.js';
import { newId } from '../lib/ids.js';

export const planImport = table => parseImport(table, allProducts());

export async function runImport(rows, onProgress = () => {}) {
  requireOnline('Impor produk');
  const now = Date.now();
  const categories = new Map(allCategories().map(c => [c.name.toLowerCase(), c.id]));
  for (let i = 0; i < rows.length; i += 100) {
    const batch = writeBatch(db);
    const moved = [];
    for (const r of rows.slice(i, i + 100)) {
      let categoryId = '';
      if (r.category) {
        categoryId = categories.get(r.category.toLowerCase());
        if (!categoryId) {
          categoryId = newId();
          categories.set(r.category.toLowerCase(), categoryId);
          batch.set(doc(db, 'categories', categoryId), { name: r.category, image: '', active: true, sort: 0, updatedAt: now });
        }
      }
      const id = newId();
      const trackStock = r.stock !== null;
      batch.set(doc(db, 'products', id), clean({
        name: r.name, nameLower: r.name.toLowerCase(), sku: r.sku, barcode: r.barcode, categoryId, description: r.description, image: '',
        price: r.price, unit: r.unit, active: r.active, trackStock, minStock: r.minStock, variants: [], branchIds: [],
        deletedAt: 0, createdAt: now, updatedAt: now,
      }));
      if (r.cost > 0) batch.set(doc(db, 'productCosts', id), { h: arrayUnion({ at: now, k: id, c: r.cost }) }, { merge: true });
      if (trackStock && r.stock > 0) {
        batch.set(doc(db, 'branches', state.branchId, 'stock', id), { productId: id, variantId: '', qty: r.stock, updatedAt: now }, { merge: true });
        moved.push({ key: id, productId: id, name: r.name, before: 0, after: r.stock, delta: r.stock });
      }
    }
    if (moved.length) {
      batch.set(doc(db, 'branches', state.branchId, 'movements', newId()), { type: 'initial', reason: 'Impor produk', ref: '', userId: me().uid, userName: me().name, at: now, lines: moved });
    }
    addAudit(batch, 'Tambah produk', `Impor ${Math.min(100, rows.length - i)} produk`);
    await batch.commit();
    onProgress(Math.min(i + 100, rows.length), rows.length);
  }
}
