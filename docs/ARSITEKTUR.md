# SMART POS: rancangan sistem

Dibuat sebelum kode, sesuai master prompt. Dua perubahan dari prompt atas permintaan pemilik proyek: antarmuka **HTML + CSS + JavaScript modular tanpa framework dan tanpa build**, database **Cloud Firestore** (bukan PostgreSQL/SQLite dan server Rust).

## Arah desain (antislop, R-37)

**Design Read:** alat kerja kasir yang dipakai cepat, sering sambil berdiri di depan pelanggan; padat, angka uang paling besar, warna hanya untuk aksi dan status.

| Dial | Nilai | Alasan |
| --- | --- | --- |
| ENERGY | 2 | Tenang. Layar ditatap berjam-jam. |
| RHYTHM | 2 | Grid teratur, padat tapi tidak sesak. |
| MOTION | 1 | Hanya transisi 150 ms untuk panel dan notifikasi. Hormati `prefers-reduced-motion`. |

Keputusan yang punya alasan (Purpose-Gate):

- Font IBM Plex Sans + Plex Mono, disimpan lokal: angka tabular, 0/O dan 1/l jelas, tetap tampil saat offline.
- Satu warna aksen hijau: hanya untuk bayar, simpan, dan status lunas.
- Tidak ada gradien, kartu kaca, ilustrasi, logo buatan, atau angka contoh. Nama toko dan logo diisi pemilik.
- Struktur menu mengikuti daftar modul di master prompt.

## 1. Arsitektur

```
Browser (HP Android, tablet, desktop)
 ├─ pages/*      tampilan per modul
 ├─ ui/*         komponen: modal, form, tabel, toast, grafik
 ├─ services/*   lapisan akses data ("API")
 ├─ lib/*        fungsi murni: hitung, format, CSV/XLSX/PDF, barcode
 ├─ printer/*    ESC/POS + transport (RawBT, USB, Serial, BLE, jaringan, dialog cetak)
 └─ core/*       Firebase, sesi, router, izin, sinkronisasi offline
        │
        ├─ Firebase Authentication (email/password, hash scrypt di server Google)
        └─ Cloud Firestore + Security Rules (otorisasi sisi server, firestore.rules)
```

Tidak ada server sendiri. Peran "backend" dan middleware otorisasi dipegang **Security Rules**: setiap baca dan tulis diperiksa di server Google, jadi menyembunyikan tombol bukan satu-satunya pengaman. Ini berjalan di paket gratis (Spark). Cloud Functions dan Cloud Storage butuh paket Blaze, jadi tidak dipakai; gambar dikompres kecil dan disimpan di Firestore.

## 2. Struktur folder

```
smart-pos/
├─ index.html, manifest.webmanifest, sw.js
├─ firestore.rules, firestore.indexes.json, firebase.json
├─ css/        tokens, base, layout, components, pos, print
├─ fonts/      IBM Plex (lisensi OFL)
├─ js/
│  ├─ config/  firebase-config.js (diisi pemilik), app.js (modul, izin, role bawaan)
│  ├─ core/    firebase, state, router, session, permissions, sync
│  ├─ lib/     dom, format, calc, ids, csv, xlsx, pdf, barcode, image
│  ├─ ui/      icons, toast, modal, form, table, states, charts
│  ├─ services/ satu file per domain
│  ├─ printer/ escpos, receipt, transports
│  └─ pages/   satu file per halaman
├─ tools/print-bridge.py  jembatan printer LAN
└─ tests/       tes hitungan, struk, file ekspor, dan konsistensi proyek
```

## 3. Skema database (Firestore)

Tabel relasional di prompt dipetakan ke koleksi. Data yang selalu dibaca bersama ditanam di dokumen induk (denormalisasi), supaya satu penjualan tersimpan utuh dan tidak bisa terduplikasi.

| Koleksi | Isi utama | Tabel di prompt |
| --- | --- | --- |
| `meta/setup` | penanda setup pertama | |
| `users/{uid}` | nama, username, email, roleId, branchIds, active | users, user_roles |
| `users/{uid}/logins/{waktu}` | waktu dan perangkat login | audit login |
| `usernames/{username}` | uid, email (login dengan username) | users (unique) |
| `roles/{roleId}` | level, allBranches, ownOnly, permissions{modul:{aksi}} | roles, permissions, role_permissions |
| `settings/store` | profil toko, pajak, diskon, struk, poin, sesi | stores, store_settings |
| `branches/{b}` | nama, kode, alamat, aktif | branches |
| `categories/{id}` | nama, gambar, aktif, urutan | categories |
| `products/{id}` | sku, barcode, harga, variants[], branchIds[] | products, product_variants |
| `productCosts/{id}` | riwayat harga modal, tidak terbaca kasir | products (harga modal) |
| `customers/{id}` | kontak, total belanja, poin, level | customers |
| `suppliers/{id}` | kontak, alamat | suppliers |
| `openShifts/{uid}` | penunjuk shift yang masih terbuka | shifts |
| `auditLogs/{id}` | pengguna, aksi, sebelum, sesudah | audit_logs |
| `branches/{b}/stock/{key}` | qty, minStock, lastTxId | inventory |
| `branches/{b}/transactions/{id}` | nomor, items[], payments[], status, history[] | transactions, transaction_items, payments |
| `branches/{b}/refunds/{id}` | txId, items, jumlah, metode, alasan | refunds |
| `branches/{b}/movements/{id}` | jenis, alasan, pengguna, lines[{before, after, delta}] | stock_movements |
| `branches/{b}/counters/{tanggal}` | nomor urut harian | unique number |
| `branches/{b}/held/{id}` | keranjang yang ditahan | (hold) |
| `branches/{b}/shifts/{id}` | modal awal, rekap, selisih | shifts |
| `branches/{b}/cash/{id}` | kas masuk, keluar, pengeluaran | cash_movements |
| `branches/{b}/expenses/{id}` | kategori, nominal, bukti | expenses |
| `branches/{b}/purchaseOrders/{id}` | items[], total, pembayaran | purchase_orders, purchase_order_items |
| `branches/{b}/notifications/{id}` | jenis, pesan, readBy[] | notifications |

Primary key = ID dokumen. Foreign key disimpan sebagai ID. Keunikan dijaga lewat ID dokumen (`usernames`, `openShifts`, `counters`). Indeks gabungan ada di `firestore.indexes.json`. Soft delete memakai `deletedAt`.

## 4. Alur autentikasi

1. Buka aplikasi. Kalau `meta/setup` belum ada, tampil layar setup (hanya email yang tertulis di `firestore.rules` yang boleh jadi Super Admin pertama).
2. Login dengan email, atau username (dicari di `usernames/` untuk mendapat email).
3. "Ingat saya" menyimpan sesi di perangkat; tanpa itu sesi hilang saat tab ditutup.
4. Profil `users/{uid}` dipantau langsung. Akun dinonaktifkan = langsung keluar.
5. Sesi habis bila tidak ada aktivitas (default 60 menit, bisa diatur). Aturan server menolak sesi lebih tua dari 30 hari.
6. Lupa password: email reset dari Firebase. Ganti password: minta password lama dulu.

Pembuatan akun oleh admin memakai instance Firebase kedua, sehingga admin tidak ikut keluar. Menghapus akun = menghapus profil (tanpa profil, akun tidak bisa membaca apa pun). Akun di Firebase Authentication hanya bisa dihapus dari Firebase Console.

## 5. Alur transaksi kasir

```
pilih produk / scan → keranjang (ID transaksi dibuat sekali di awal)
 → diskon, pelanggan, catatan → Bayar → isi pembayaran → konfirmasi
 → online : runTransaction (baca stok + nomor urut, tulis transaksi, stok,
            mutasi, pelanggan, log) dalam satu kesatuan
 → offline: writeBatch dengan increment(), nomor memakai kode perangkat,
            masuk antrean "menunggu sinkron"
 → struk (cetak otomatis bila diaktifkan) → keranjang baru
```

**Anti duplikat:** ID transaksi dibuat saat keranjang dibuat. Kirim ulang menulis dokumen yang sama, dan aturan server menolak pengurangan stok kedua untuk ID itu.

**Konflik offline:** penjualan offline sudah terjadi di dunia nyata, jadi tidak ditolak karena stok. Stok boleh minus lalu ditandai untuk diperiksa. Transaksi dianggap tersinkron hanya setelah dibaca ulang dari server.

**Validasi server:** total harus cocok dengan rumus, stok berkurang persis sebanyak qty terjual dan hanya bersama transaksi baru, diskon kasir dibatasi persentase di pengaturan, nomor urut hanya boleh naik satu.

## 6. Rancangan UI/UX

- **Desktop:** sidebar tetap, bar atas (cabang, status online, notifikasi, akun).
- **Kasir desktop/tablet:** produk di kiri, keranjang di kanan, total selalu terlihat.
- **Kasir HP:** grid produk penuh, bar bawah "Keranjang · total" membuka panel keranjang.
- **Tabel HP:** tiap baris berubah jadi blok berlabel, tanpa geser ke samping.
- Target sentuh minimal 44 px, fokus keyboard terlihat, terang dan gelap.
- Shortcut kasir: `F2` cari, `F4` bayar, `F8` tahan, `F9` panggil, `Esc` tutup.

## Rumus laporan

- Omzet = jumlah harga × qty sebelum diskon dan pajak.
- Pendapatan bersih = total bayar - pajak - pengembalian dana.
- HPP = harga modal saat dijual × qty, dikurangi barang retur yang kembali ke stok.
- Laba kotor = pendapatan bersih - HPP.
- Laba bersih = laba kotor - pengeluaran. Pembelian stok dari supplier bukan pengeluaran (masuk HPP).
