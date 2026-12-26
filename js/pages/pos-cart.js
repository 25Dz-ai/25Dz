// Model keranjang (fungsi murni). Disimpan di perangkat supaya tidak hilang saat halaman dimuat ulang.
import { newId } from '../lib/ids.js';
import { num } from '../lib/format.js';

export const newCart = () => ({
  id: newId(), items: [], customer: null, customerPoints: 0, memberPercent: 0,
  discountType: 'amount', discountValue: 0, fee: 0, note: '', pointsUsed: 0,
});

export function loadCart(key) {
  try {
    const c = JSON.parse(localStorage.getItem(key));
    return c?.items ? { ...newCart(), ...c } : newCart();
  } catch { return newCart(); }
}
export const saveCart = (key, cart) => localStorage.setItem(key, JSON.stringify(cart));

export function lineDiscount(line) {
  const gross = Math.round(line.price * line.qty);
  const v = Math.max(0, line.discountValue || 0);
  return line.discountType === 'percent' ? Math.round(gross * Math.min(v, 100) / 100) : Math.min(Math.round(v), gross);
}

const check = (line, qty, available) =>
  (line.trackStock && qty > available + 1e-9 ? `Stok ${line.name} tinggal ${num(available)}` : '');

// Mengembalikan pesan galat, atau string kosong bila berhasil.
export function addItem(cart, item, qty, available) {
  let line = cart.items.find(i => i.key === item.key);
  const total = Math.round(((line?.qty || 0) + qty) * 1000) / 1000;
  const error = check(line || item, total, available);
  if (error) return error;
  if (line) line.qty = total;
  else {
    line = {
      key: item.key, productId: item.productId || '', variantId: item.variantId || '', name: item.name, price: item.price,
      qty: total, unit: item.unit || '', trackStock: !!item.trackStock, minStock: item.minStock || 0, discountType: 'amount', discountValue: 0,
    };
    cart.items.push(line);
  }
  line.discount = lineDiscount(line);
  return '';
}

export function setQty(cart, key, qty, available) {
  const line = cart.items.find(i => i.key === key);
  if (!line) return '';
  if (!(qty > 0)) { cart.items = cart.items.filter(i => i !== line); return ''; }
  const error = check(line, qty, available);
  if (error) return error;
  line.qty = Math.round(qty * 1000) / 1000;
  line.discount = lineDiscount(line);
  return '';
}

export function setCustomer(cart, customer, settings) {
  cart.customer = customer ? { id: customer.id, name: customer.name, member: customer.member || 'none' } : null;
  cart.customerPoints = customer?.points || 0;
  cart.memberPercent = customer && customer.member !== 'none' ? Number(settings.member?.[customer.member]) || 0 : 0;
  cart.pointsUsed = 0;
}

// Aturan diskon per role, sama dengan yang diperiksa server.
export function discountProblem(totals, { canGive, canApprove, maxPercent }) {
  const manual = totals.itemDiscount + totals.cartDiscount;
  if (!manual) return '';
  if (!canGive) return 'Role Anda tidak boleh memberi diskon.';
  if (!canApprove && manual * 100 > totals.subtotal * maxPercent + 100) return `Diskon melebihi batas ${maxPercent}% untuk role Anda.`;
  return '';
}

// Samakan harga keranjang dengan katalog terbaru.
export function syncPrices(cart, sellableByKey) {
  const changed = [];
  for (const line of cart.items) {
    const now = line.productId && sellableByKey.get(line.key);
    if (now && now.price !== line.price) {
      line.price = now.price;
      line.discount = lineDiscount(line);
      changed.push(line.name);
    }
  }
  return changed;
}
