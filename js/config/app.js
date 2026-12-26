// Konstanta aplikasi: modul, aksi izin, role bawaan, pengaturan bawaan.
export const APP_NAME = 'SMART POS';
export const TZ = 'Asia/Jakarta';

export const TIMEZONES = {
  'Asia/Jakarta': 'WIB (Jakarta)', 'Asia/Pontianak': 'WIB (Pontianak)',
  'Asia/Makassar': 'WITA (Makassar)', 'Asia/Jayapura': 'WIT (Jayapura)',
};

export const ACTIONS = [
  ['view', 'Lihat'], ['create', 'Tambah'], ['edit', 'Ubah'], ['delete', 'Hapus'],
  ['approve', 'Setujui'], ['export', 'Ekspor'], ['print', 'Cetak'],
];

export const MODULES = {
  dashboard: 'Dashboard',
  pos: 'Kasir',
  discounts: 'Diskon',
  transactions: 'Transaksi',
  shifts: 'Shift kas',
  products: 'Produk',
  categories: 'Kategori',
  inventory: 'Stok',
  customers: 'Pelanggan',
  suppliers: 'Supplier',
  purchases: 'Pembelian',
  expenses: 'Pengeluaran',
  reports: 'Laporan',
  users: 'Karyawan',
  roles: 'Role dan izin',
  branches: 'Cabang',
  settings: 'Pengaturan',
  audit: 'Audit log',
};

// Hanya aksi yang benar-benar diperiksa aplikasi atau server yang bisa diatur.
export const MODULE_ACTIONS = {
  dashboard: ['view'],
  pos: ['view', 'create'],
  discounts: ['create', 'approve'],
  transactions: ['view', 'approve', 'export', 'print'],
  shifts: ['view', 'create', 'edit', 'approve'],
  products: ['view', 'create', 'edit', 'delete', 'export', 'print'],
  categories: ['view', 'create', 'edit', 'delete'],
  inventory: ['view', 'create', 'edit', 'export'],
  customers: ['view', 'create', 'edit', 'delete', 'export'],
  suppliers: ['view', 'create', 'edit', 'delete'],
  purchases: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print'],
  expenses: ['view', 'create', 'edit', 'delete', 'export'],
  reports: ['view', 'export'],
  users: ['view', 'create', 'edit', 'delete'],
  roles: ['view'],
  branches: ['view', 'create', 'edit', 'delete'],
  settings: ['view', 'edit'],
  audit: ['view', 'export'],
};

const all = () => Object.fromEntries(ACTIONS.map(([a]) => [a, true]));
const some = (...list) => Object.fromEntries(ACTIONS.map(([a]) => [a, list.includes(a)]));
const matrix = spec => Object.fromEntries(Object.keys(MODULES).map(m => [m, spec[m] ?? some()]));

export const DEFAULT_ROLES = {
  superadmin: {
    name: 'Super Admin', level: 100, allBranches: true, ownOnly: false,
    permissions: Object.fromEntries(Object.keys(MODULES).map(m => [m, all()])),
  },
  owner: {
    name: 'Owner', level: 80, allBranches: true, ownOnly: false,
    permissions: matrix({
      dashboard: some('view'), pos: some('view', 'create', 'print'), discounts: some('view', 'create', 'approve'),
      transactions: some('view', 'approve', 'export', 'print'), shifts: some('view', 'create', 'edit', 'approve', 'export', 'print'),
      products: all(), categories: all(), inventory: some('view', 'export'),
      customers: all(), suppliers: some('view', 'create', 'edit'), purchases: some('view', 'approve', 'export'),
      expenses: some('view', 'create', 'edit', 'delete', 'export'), reports: some('view', 'export', 'print'),
      users: some('view', 'create', 'edit', 'delete'), roles: some('view'),
      branches: some('view', 'create', 'edit'), settings: some('view', 'edit'), audit: some('view'),
    }),
  },
  admin: {
    name: 'Admin', level: 60, allBranches: false, ownOnly: false,
    permissions: matrix({
      dashboard: some('view'), pos: some('view', 'create', 'print'), discounts: some('view', 'create', 'edit', 'approve'),
      transactions: some('view', 'approve', 'export', 'print'), shifts: some('view', 'create', 'edit', 'approve', 'print'),
      products: all(), categories: all(), inventory: some('view', 'create', 'edit', 'approve', 'export'),
      customers: some('view', 'create', 'edit'), suppliers: all(), purchases: some('view', 'create', 'edit', 'approve', 'print', 'export'),
      expenses: some('view', 'create', 'edit', 'export'), reports: some('view', 'export', 'print'),
      users: some('view', 'create', 'edit'), branches: some('view'),
    }),
  },
  cashier: {
    name: 'Kasir', level: 20, allBranches: false, ownOnly: true,
    permissions: matrix({
      pos: some('view', 'create', 'print'), discounts: some('view', 'create'),
      transactions: some('view', 'print'), shifts: some('view', 'create', 'edit', 'print'),
      products: some('view'), categories: some('view'), customers: some('view', 'create'),
    }),
  },
  inventory: {
    name: 'Staf Gudang', level: 20, allBranches: false, ownOnly: false,
    permissions: matrix({
      products: some('view'), categories: some('view'),
      inventory: some('view', 'create', 'edit', 'export'),
      suppliers: some('view'), purchases: some('view', 'edit'),
    }),
  },
};

export const DEFAULT_SETTINGS = {
  name: 'Nama Toko Anda',
  address: '',
  phone: '',
  email: '',
  extraInfo: '',
  logo: '',
  currency: 'IDR',
  timezone: TZ,
  txTemplate: 'TRX-{TGL}-{URUT}',
  requireShift: true,
  tax: { enabled: false, name: 'PPN', rate: 11, inclusive: false },
  discount: { maxCashierPercent: 10 },
  loyalty: { enabled: false, spendPerPoint: 10000, pointValue: 100 },
  member: { silver: 2, gold: 5 },
  receipt: { header: '', thanks: 'Terima kasih telah berbelanja!', returnInfo: '', footer: '', showHours: false },
  notifySales: true,
  sessionIdleMinutes: 60,
  hours: { open: '08:00', close: '21:00' },
  backupReminderDays: 7,
};

export const PAY_METHODS = {
  cash: 'Tunai', transfer: 'Transfer bank', qris: 'QRIS', debit: 'Debit', ewallet: 'E-wallet',
};

export const TX_STATUS = {
  paid: 'Lunas', pending: 'Menunggu bayar', cancelled: 'Dibatalkan',
  refunded: 'Direfund', partial_refund: 'Refund sebagian',
};

export const EXPENSE_CATEGORIES = ['Operasional', 'Listrik', 'Air', 'Gaji', 'Transportasi', 'Pembelian perlengkapan', 'Lainnya'];

export const MOVEMENT_TYPES = {
  initial: 'Stok awal', in: 'Stok masuk', out: 'Stok keluar', adjust: 'Penyesuaian', opname: 'Stock opname',
  sale: 'Penjualan', refund: 'Retur', cancel: 'Pembatalan', purchase: 'Penerimaan barang',
  transfer_out: 'Transfer keluar', transfer_in: 'Transfer masuk',
};

export const UNITS = ['pcs', 'porsi', 'cup', 'botol', 'pak', 'dus', 'kg', 'gram', 'liter', 'ml', 'meter'];
