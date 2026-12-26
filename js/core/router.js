// Router berbasis hash. Setiap halaman: default export async (root, params) => cleanup?
import { render, $ } from '../lib/dom.js';
import { can } from './permissions.js';
import { loading, errorState, empty } from '../ui/states.js';

export const ROUTES = [
  { path: 'dashboard', label: 'Dashboard', icon: 'dashboard', module: 'dashboard' },
  { path: 'pos', label: 'Kasir', icon: 'pos', module: 'pos' },
  { path: 'transactions', label: 'Transaksi', icon: 'receipt', module: 'transactions' },
  { path: 'shifts', label: 'Shift kas', icon: 'wallet', module: 'shifts' },
  { path: 'products', label: 'Produk', icon: 'box', module: 'products' },
  { path: 'categories', label: 'Kategori', icon: 'tag', module: 'categories' },
  { path: 'inventory', label: 'Stok', icon: 'layers', module: 'inventory' },
  { path: 'customers', label: 'Pelanggan', icon: 'users', module: 'customers' },
  { path: 'suppliers', label: 'Supplier', icon: 'truck', module: 'suppliers' },
  { path: 'purchases', label: 'Pembelian', icon: 'clipboard', module: 'purchases' },
  { path: 'expenses', label: 'Pengeluaran', icon: 'bank', module: 'expenses' },
  { path: 'reports', label: 'Laporan', icon: 'chart', module: 'reports' },
  { path: 'users', label: 'Karyawan', icon: 'user', module: 'users' },
  { path: 'roles', label: 'Role dan izin', icon: 'shield', module: 'roles' },
  { path: 'branches', label: 'Cabang', icon: 'store', module: 'branches' },
  { path: 'settings', label: 'Pengaturan', icon: 'settings', module: 'settings' },
  { path: 'audit', label: 'Audit log', icon: 'list', module: 'audit' },
  { path: 'printer', label: 'Printer', icon: 'printer', module: 'pos' },
  { path: 'notifications', label: 'Notifikasi', hidden: true },
  { path: 'account', label: 'Akun saya', hidden: true },
];

export const allowed = r => !r.module || can(r.module, 'view') || (r.path === 'printer' && can('transactions', 'print'));
export const homePath = () => ROUTES.find(r => !r.hidden && allowed(r))?.path || 'account';

export const parseHash = () => {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  return { path, params: Object.fromEntries(new URLSearchParams(query || '')) };
};
export const go = path => { if (location.hash === `#/${path}`) refresh(); else location.hash = `#/${path}`; };

let outlet = null, cleanup = null, token = 0, onRoute = () => {};

export function startRouter(el, onChange) {
  outlet = el;
  onRoute = onChange;
  window.addEventListener('hashchange', refresh);
  refresh();
}
export function stopRouter() {
  window.removeEventListener('hashchange', refresh);
  token++;
  cleanup?.();
  cleanup = null;
  outlet = null;
}

export async function refresh() {
  if (!outlet) return;
  const { path, params } = parseHash();
  const route = ROUTES.find(r => r.path === path);
  if (!route) { location.replace(`#/${homePath()}`); return; }
  const mine = ++token;
  cleanup?.();
  cleanup = null;
  document.querySelectorAll('dialog.modal').forEach(d => d.remove());
  onRoute(route);
  const page = document.createElement('div');
  page.className = `page page-${route.path}`;
  outlet.replaceChildren(page);
  if (!allowed(route)) {
    render(page, empty('Tidak ada akses', 'Role Anda tidak punya izin membuka halaman ini.'));
    return;
  }
  render(page, loading());
  try {
    const mod = await import(`../pages/${route.path}.js`);
    if (mine !== token) return;
    const done = await mod.default(page, params);
    if (mine !== token) done?.(); else cleanup = done || null;
  } catch (err) {
    console.error(err);
    if (mine !== token) return;
    render(page, errorState(err));
    $('[data-retry]', page)?.addEventListener('click', refresh);
  }
}
