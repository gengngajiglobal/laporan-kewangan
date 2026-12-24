# Laporan Kewangan

Laporan jualan lawan target setiap jabatan Geng Ngaji Global. Special Project hanya dipaparkan bagi tahun projek itu berjalan.
Page: https://gengngajiglobal.github.io/laporan-kewangan/

**Repo ini public.** Jangan commit kunci `service_role`, kata laluan, e-mel staf atau data jualan.

- `index.html`, `styles.css`, `app.js`: halaman (tiada langkah build)
- `manifest.json`, `assets/ikon-*`: supaya page boleh disimpan sebagai app di telefon
- `config.js`: alamat Supabase, kunci `anon` dan tarikh mula
- `supabase/functions/lk-masuk`: log masuk staf dengan no. telefon + PIN 6 digit (PIN pertama dipilih sendiri; pengurus reset dalam Tetapan)
- `supabase/functions/lk-staf`: kata laluan untuk staf yang guna e-mel (pengurus sahaja)
- `eksport.js`: penulis fail Excel tanpa pustaka luar
- `ujian/`: halaman ujian dengan jualan rekaan; perubahan kekal dalam browser sahaja
- Database: Supabase GNG-Hub, jadual `lk_*`. Akses ikut jabatan dikawal oleh RLS. Sejarah migrasi bermula `laporan_kewangan_`.

Jabatan disimpan ikut tahun dalam `lk_jabatan`, jadi perubahan 2027 tidak mengubah laporan 2026.
Akses staf dan jabatan diurus dalam tab **Tetapan**.

Kawalan: setiap perubahan direkod dalam `lk_log`; staf boleh ubah sesuatu bulan hingga 7 hari selepas bulan itu tamat;
salinan harian disimpan dalam `lk_sandaran` (pg_cron `lk_harian`, 2:30 pagi MYT).
