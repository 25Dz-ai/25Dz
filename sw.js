// Service worker: aplikasi tetap bisa dibuka tanpa internet.
// Berkas aplikasi: jaringan dulu (pembaruan langsung terpakai), cache bila jaringan gagal atau lebih dari 4 detik.
// Firebase SDK: alamatnya memuat nomor versi, jadi cache dulu.
// Naikkan VERSION setiap kali daftar berkas berubah.
const VERSION = 'v1';
const CACHE = `smart-pos-${VERSION}`;
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';
const SDK_FILES = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'];

const PAGES = ['account', 'audit', 'branches', 'categories', 'customers', 'dashboard', 'expenses', 'inventory', 'login',
  'notifications', 'pos', 'pos-cart', 'pos-payment', 'pos-tools', 'printer', 'products', 'purchases', 'reports', 'roles',
  'settings', 'shifts', 'suppliers', 'transactions', 'users'];
const SHELL = [
  './index.html',
  './manifest.webmanifest',
  ...['tokens', 'base', 'layout', 'components', 'pos', 'print'].map(n => `./css/${n}.css`),
  ...['sans-400', 'sans-500', 'sans-600', 'sans-700', 'mono-400', 'mono-600'].map(n => `./fonts/plex-${n}.woff2`),
  './js/boot-guard.js',
  './js/main.js',
  ...['app', 'firebase-config'].map(n => `./js/config/${n}.js`),
  ...['firebase', 'permissions', 'router', 'session', 'state', 'sync', 'theme'].map(n => `./js/core/${n}.js`),
  ...['barcode', 'calc', 'chunk', 'csv', 'dom', 'format', 'ids', 'image', 'pdf', 'product-import', 'reporting', 'xlsx'].map(n => `./js/lib/${n}.js`),
  ...PAGES.map(n => `./js/pages/${n}.js`),
  ...['escpos', 'index', 'receipt', 'transports'].map(n => `./js/printer/${n}.js`),
  ...['admin', 'audit', 'auth', 'backup', 'catalog', 'customers', 'expenses', 'import', 'notify', 'purchasing', 'sales',
    'shifts', 'stock'].map(n => `./js/services/${n}.js`),
  ...['charts', 'export', 'form', 'icons', 'modal', 'print', 'range', 'shell', 'states', 'table', 'toast'].map(n => `./js/ui/${n}.js`),
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(url => new Request(url, { cache: 'reload' })));
    await cache.addAll(SDK_FILES.map(name => SDK + name));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('smart-pos-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function networkFirst(request, key) {
  const cache = await caches.open(CACHE);
  const network = fetch(request, { cache: 'no-cache' }).then(res => {
    if (res.ok && !res.redirected) cache.put(key, res.clone());
    return res;
  });
  const cached = await cache.match(key, { ignoreSearch: true });
  if (!cached) return network;
  const slow = new Promise(resolve => setTimeout(resolve, 4000, cached));
  return Promise.race([network.catch(() => cached), slow]);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.url.startsWith(SDK)) return event.respondWith(cacheFirst(request));
  if (new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(networkFirst(request, request.mode === 'navigate' ? './index.html' : request));
});
