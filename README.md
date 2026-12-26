# SMART POS

Aplikasi kasir berbasis web: HTML, CSS, dan JavaScript modular tanpa framework dan tanpa build, database Cloud Firestore, login Firebase Authentication. Dibuka lewat browser di HP, tablet, atau komputer. Bukan APK.

Struktur data, alur kasir, dan alur login dijelaskan di [docs/ARSITEKTUR.md](docs/ARSITEKTUR.md).

## Yang perlu disiapkan

- Akun Google dan satu proyek Firebase. Paket gratis (Spark) cukup: Cloud Functions dan Cloud Storage tidak dipakai.
- Node.js di komputer, untuk memasang Firebase CLI.
- Browser Chrome atau Edge terbaru, terutama kalau mau cetak lewat Bluetooth, USB, atau port serial.

## Pasang (sekali saja)

1. Buat proyek di [Firebase Console](https://console.firebase.google.com).
2. **Authentication** > Sign-in method > aktifkan **Email/Password**.
3. **Firestore Database** > Create database > pilih lokasi `asia-southeast2` (Jakarta) > mode **production**.
4. **Project settings** > Your apps > tambah **Web app**. Salin `apiKey`, `authDomain`, `projectId`, dan `appId` ke `js/config/firebase-config.js`.
5. Buka `firestore.rules`, ganti `ganti-dengan-email-superadmin@example.com` dengan email Anda (huruf kecil semua).
6. Di folder proyek:

   ```bash
   npm install -g firebase-tools
   firebase login
   firebase use --add
   firebase deploy
   ```

   Perintah terakhir mengunggah aturan keamanan, indeks, dan aplikasinya, lalu menampilkan alamat seperti `https://<id-proyek>.web.app`.
7. Buka alamat itu. Di layar "Buat akun Super Admin pertama", pakai email yang sama dengan di `firestore.rules`. Lakukan segera setelah deploy.

Kalau tidak mau memakai CLI: tempel isi `firestore.rules` di Firestore > Rules lalu Publish, dan unggah folder ini ke hosting statis HTTPS mana saja. Indeks untuk daftar transaksi kasir bisa dibuat dari tautan di pesan galat (tampil di konsol browser saat kasir pertama kali membuka halaman Transaksi).

### Mencoba di komputer sendiri

```bash
python3 -m http.server 8080
```

Buka `http://localhost:8080`. Aplikasi tidak bisa dibuka langsung sebagai file (`file://`).

## Setelah masuk

1. **Pengaturan**: profil toko dan logo, pajak, batas diskon kasir, poin, isi struk, jam buka.
2. **Cabang**: ubah nama cabang "Pusat", tambah cabang lain bila perlu.
3. **Karyawan**: buat akun untuk kasir, admin, atau staf gudang.
4. **Kategori** dan **Produk**: tambah satu per satu atau impor CSV/Excel (tombol "Unduh contoh format" ada di jendela impor).
5. **Kasir**: buka shift, lalu mulai menjual.

Untuk HP dan tablet: buka alamat aplikasi di Chrome, lalu pilih "Tambahkan ke layar utama". Ikon aplikasi belum ada; tambahkan PNG 192 dan 512 piksel milik Anda di `manifest.webmanifest` bila perlu.

Shortcut keyboard di layar kasir: `F2` cari, `F4` bayar, `F8` tahan, `F9` panggil transaksi yang ditahan.

Setiap akun harus login ulang paling lambat 30 hari setelah login terakhir.

## Printer thermal

Atur di halaman **Printer** (disimpan per perangkat). Tidak semua printer didukung; coba dulu dengan tombol tes cetak.

| Cara | Cocok untuk | Catatan |
| --- | --- | --- |
| Dialog cetak browser | semua printer yang sudah terpasang di sistem | cadangan paling aman; atur ukuran kertas dan margin di dialog |
| RawBT | Android dengan printer Bluetooth, USB, atau WiFi | pasang aplikasi RawBT di perangkat |
| Bluetooth LE langsung | printer BLE di Chrome Android atau desktop | printer Bluetooth klasik (SPP) tidak bisa |
| USB langsung | Chrome atau Edge | di Windows sering gagal karena driver printer memegang perangkatnya; pakai dialog cetak |
| Port serial | Chrome atau Edge di desktop | isi baud rate sesuai printer |
| LAN/WiFi lewat print bridge | printer jaringan (port 9100) | jalankan skrip di bawah pada komputer kasir |

```bash
python3 tools/print-bridge.py --origin https://<id-proyek>.web.app
```

`--origin` membatasi agar hanya aplikasi Anda yang bisa mengirim cetakan. Skrip hanya meneruskan ke alamat jaringan lokal, port 9100 sampai 9109.

## Mode offline

- Buka aplikasi sekali dalam keadaan online supaya berkasnya tersimpan di perangkat.
- Saat offline, penjualan disimpan di perangkat, nomor struk memakai kode perangkat, dan statusnya "menunggu sinkron". Transaksi baru dianggap tersinkron setelah terbaca dari server.
- Stok tidak menolak penjualan offline (barangnya sudah dibawa pembeli), jadi stok bisa minus. Periksa halaman Stok setelah sinkron.
- Kalau server menolak (misalnya tarif pajak diubah saat perangkat offline), transaksi muncul sebagai "gagal" di tombol status bar atas. Kirim ulang atau catat lalu buang.
- Antrean milik tiap kasir terpisah. Transaksi yang belum terkirim tetap tersimpan di perangkat dan terkirim saat kasir yang membuatnya login lagi di perangkat itu.
- Butuh internet: login pertama, pembatalan dan refund, perubahan stok manual, penerimaan barang dan pembayaran supplier, impor produk, mengelola akun dan cabang, tutup shift, backup.

## Backup

**Pengaturan** > backup (Super Admin) mengunduh seluruh data sebagai satu file JSON. File itu berisi data pelanggan dan harga modal, jadi simpan di tempat aman. Pemulihan menimpa dokumen dengan ID yang sama; audit log tidak ditimpa. Tidak ada backup terjadwal otomatis di paket gratis.

Kuota harian Firestore dan Hosting paket gratis bisa dilihat di [halaman harga Firebase](https://firebase.google.com/pricing). Laporan dengan rentang panjang membaca banyak dokumen.

## Tes

```bash
npm test
```

Butuh Node.js 20 atau lebih baru, tanpa pasang paket apa pun.

## Keterbatasan

- Aturan keamanan (`firestore.rules`) belum pernah dijalankan terhadap Firestore asli atau emulator; hanya sintaksnya yang diperiksa. Jalankan daftar uji di bawah sebelum dipakai untuk uang sungguhan.
- Aturan server tidak mencocokkan harga barang dan subtotal dengan katalog, tidak memaksa stok setiap barang ikut berkurang, dan diskon member hanya dibatasi persentase Silver/Gold tanpa memeriksa tingkat pelanggannya. Kasir yang paham teknis bisa memalsukan angka lewat konsol browser, jadi cocokkan laporan dengan uang dan stok fisik.
- Login dengan username membuat tabel `usernames` bisa dibaca satu per satu tanpa login: orang yang menebak username bisa mengetahui emailnya.
- Alamat IP tidak tercatat di audit log karena browser tidak bisa mengetahuinya. Yang tercatat: pengguna, waktu, perangkat.
- Pendaftaran akun Firebase dari sisi klien tetap aktif (dipakai untuk membuat akun karyawan). Akun tanpa profil di toko tidak bisa membaca data apa pun.
- Menghapus karyawan menghapus profilnya. Akun loginnya hanya bisa dihapus dari Firebase Console.
- Batas percobaan login (5 kali lalu jeda 60 detik) ada di browser; pembatasan di server memakai bawaan Firebase Authentication.
- Kamera sebagai pemindai barcode tergantung dukungan browser. Pemindai barcode USB atau Bluetooth yang bekerja seperti keyboard selalu bisa dipakai.

## Daftar uji setelah deploy

Coba berurutan dengan dua akun. Kalau ada tindakan yang gagal dengan "permission-denied", catat tindakannya.

1. Super Admin: buat toko, satu kategori, satu produk berstok 5, dan satu akun Kasir.
2. Kasir: login. Menu Laporan, Karyawan, dan Pengaturan tidak boleh muncul.
3. Kasir: buka shift, jual 2 barang tunai. Stok jadi 3, struk tampil.
4. Kasir: coba diskon di atas batas. Harus ditolak.
5. Kasir: coba jual 10 barang. Harus ditolak karena stok.
6. Kasir: batalkan transaksi dengan otorisasi Super Admin. Stok kembali 5.
7. Kasir: matikan internet, jual 1 barang, nyalakan lagi. Status antrean hilang dan transaksi muncul di daftar.
8. Kasir: jual satu struk berisi 20 produk berbeda (tambahkan produknya lewat impor). Harus berhasil; ini menguji batas aturan Firestore pada struk besar.
9. Kasir: tutup shift dan cocokkan uang seharusnya.
10. Super Admin: cek Laporan dan Audit log memuat semua kejadian di atas.
