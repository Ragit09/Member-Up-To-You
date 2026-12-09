# Up To You — Coffee & Membership

Website sistem membership **Kedai Up To You** yang terhubung langsung ke **Firebase Authentication & Firestore (`kedai-uptoyou`)** dan siap di-deploy ke **Netlify** (`publish = "public"`).

## Struktur Fitur

- **Halaman Publik ([index.html](public/index.html))**: Informasi program membership, perbandingan keuntungan member vs non-member, dan pratinjau kartu digital.
- **Login Multi-Role ([login.html](public/login.html))**: Autentikasi Firebase menggunakan Email & Password, otomatis mengarahkan ke Dashboard Admin (`admin.html`) atau Dashboard Member (`customer.html`).
- **Dashboard Admin & Kasir ([admin.html](public/admin.html))**:
  - **Ikhtisar**: Total member, cup terjual, cup ditukar, total poin aktif, serta tabel riwayat transaksi (`memberTransactions`).
  - **Kasir & Scan QR**: Pemindai QR kamera (`html5-qrcode`) + pencarian manual (ID `UTY-`, Nama, Email, atau No. WhatsApp), tombol cepat tambah cup (`+10 poin/cup`), dan klaim reward (`-100 poin = 1 free cup`) menggunakan transaksi atomik Firestore (`runTransaction`).
  - **Tambah / Edit Member**: Membuat akun member baru menggunakan *secondary Firebase App instance* (sesi admin tidak terputus), lengkap dengan pratinjau kartu digital *real-time*, cetak kartu, dan unduh QR.
  - **Daftar Member**: Pencarian instan, edit data, hapus data Firestore, dan cetak ulang kartu member.
- **Dashboard Member ([customer.html](public/customer.html))**: Saldo poin, progress bar menuju free cup berikutnya, riwayat transaksi, kartu member QR digital (salin ID, perbesar QR, unduh QR), profil, serta ganti password.

## Menjalankan Secara Lokal

```bash
npm install
npm start
```

Buka `http://localhost:3000` di browser.

## Deploy ke Netlify

1. Pastikan folder publish adalah `public` (sudah diatur di `netlify.toml`).
2. Upload atau hubungkan repositori ke Netlify.
3. Di **Firebase Console → Authentication → Settings → Authorized domains**, tambahkan domain Netlify baru Anda agar proses login diizinkan.
