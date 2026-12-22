# Presensi Pelatihan Tenaga Pendidik 2026

Aplikasi presensi online (satu halaman) untuk Pelatihan Tenaga Pendidik 21–22 Desember 2026.
- **Pengisi (publik)**: membuka halaman, pilih sesi yang terbuka, isi jumlah peserta + tanda tangan, kirim.
- **Admin**: klik tab **Rekap Presensi** → login username/password → lihat tabel rekap, filter hari/sesi, unduh CSV, edit nama SK/SM, hapus data (per baris / semua).

URL publik: https://lianggii.github.io/presensi-pelatihan-tendik-2026/

## Arsitektur

```
Pengisi (browser)  ──INSERT──►  Supabase Postgres (tabel public.presensi)
Admin (browser)    ──SELECT──►  (hanya setelah login; anon ditolak RLS)
Laptop admin       ──tarik──►   node rekap.mjs  →  data/presensi.jsonl, data/rekap.csv
```

- Halaman publik di-host di **GitHub Pages** (folder `docs/`).
- Data disimpan di **Supabase** (Postgres). `anon` hanya boleh INSERT; SELECT & DELETE hanya untuk user login (admin).
- `rekap.mjs` menarik semua data ke folder lokal memakai `service_role` key dari `.env.local`.

## Struktur

```
docs/index.html     Halaman aplikasi (form + rundown + tab rekap admin)
rekap.mjs           Tarik data Supabase -> data/presensi.jsonl + data/rekap.csv
.env.local          RAHASIA: SUPABASE_URL + SUPABASE_SERVICE_KEY (gitignored)
data/               Hasil tarikan (gitignored)
```

## Login Admin

Buka halaman publik → klik tab **Rekap Presensi** → masukkan username/password.

- Username: `admin`
- Password: lihat di dashboard Supabase (Auth → Users) / tanyakan pembuat.

Catatan: di Supabase Auth, akun admin memakai email `admin@admin.presensi.local`.
Kode halaman mengubah username `admin` (tanpa `@`) menjadi email itu otomatis.

## Menarik data ke folder lokal

```bash
cd "presensi tendik"
node rekap.mjs            # sekali jalan
node rekap.mjs --watch    # ulangi tiap 30 detik
```

Hasil:
- `data/presensi.jsonl` — append-only, satu baris JSON per laporan (baris yang diedit admin bisa muncul >1×; ambil yang terakhir per `id`)
- `data/rekap.csv` — semua data terbaru, siap dibuka di Excel

## Mengubah data

Harus login admin di halaman (tab **Rekap Presensi**):

- **Edit** di tiap baris tabel → ubah **Nama SK/SM** pada laporan itu.
- **Hapus** di tiap baris tabel → hapus satu laporan.
- **Hapus Semua Data** di atas tabel → hapus seluruh laporan (ada konfirmasi).

Ketiganya memakai policy RLS role `authenticated` (`admin_update`, `admin_delete`), jadi anon tidak bisa mengubah/menghapus.

Catatan: perubahan/hapus di server tidak mengubah salinan lokal di `data/`. Jalankan `node rekap.mjs` lagi —
baris baru ditambahkan, dan baris yang diubah admin (mis. nama SK/SM diedit) ditambahkan ulang sebagai versi terbaru
di `data/presensi.jsonl` (pakai baris terakhir per `id` bila membaca JSONL). `data/rekap.csv` selalu ditulis ulang lengkap.

## Hari sesi & hari input di rekap

Rundown punya 6 sesi dalam 2 hari: **Sesi 1–3 = Hari 1** (Senin, 21 Des 2026), **Sesi 4–6 = Hari 2** (Selasa, 22 Des 2026).

Di tab Rekap:

- Filter **Filter Hari** (Semua / Hari 1 / Hari 2) — berdasarkan tanggal input (`created_at`, WITA).
- Kolom **Hari Input** — hari saat laporan dikirim (mis. "Hari 2" bila Sesi 1 diisi di hari ke-2).
- Di kolom **Sesi** ada keterangan jadwal harinya: `SESI 1` + `Hari 1 • Senin, 21 Desember 2026`.
- CSV/Supabase memuat kolom `Hari Input` dan `Hari Sesi`.

Jadi dua laporan "SESI 1" tetap bisa dibedakan: yang diisi hari ke-1 dan yang diisi hari ke-2.

## Filter & template Nama SK/SM

Di tab Rekap ada **Filter SK/SM** (dropdown berisi semua SK/SM yang pernah melapor + jumlah laporannya).
Filter ini menggabungkan perbedaan huruf besar/kecil dan spasi ganda — `SM lagaligo` dan `SM LAGALIGO`
dianggap satu entitas yang sama, jadi tidak ada lagi data yang tercecer karena salah ketik.

Nama SK/SM di form presensi **tidak lagi diketik bebas** — pengisi memilih dari dropdown.
Daftar resminya ada di `docs/index.html`:

```js
const LEMBAGA_TEMPLATE = [
  'SK Tobaraka & SM Gorontalo',
  'SM Wonua Barakati',
  'SM Lagaligo',
  'SK L. Lontara',
  'SM Negeri Cinta',
];
```

Untuk menambah/mengganti nama: ubah array itu, lalu commit & push (`docs/index.html`).
Modal **Edit** di tab Rekap memakai daftar yang sama sebagai saran (`datalist`), tapi admin masih bisa
mengetik nama baru bila perlu.

## Isian form presensi

| Kolom | Wajib | Keterangan |
|---|---|---|
| Nama SK/SM | ya | pilih dari daftar template (tidak bisa ketik bebas) |
| Target Peserta | ya | |
| Hadir Bersama / Hadir Mandiri / Telat / Izin / Sakit / Tanpa Keterangan | ya | total keenamnya harus sama dengan Target (peringatan bila beda) |
| Keterangan Tambahan | tidak | teks bebas, maks 500 karakter |
| Tanda Tangan / Nama Lengkap Pengisi | ya | |

Hadir dipisah dua: **Hadir Bersama** (mengikuti sesi) dan **Hadir Mandiri**.
Di tabel `public.presensi` keduanya jadi kolom `hadir_bersama` dan `hadir_mandiri`
(data lama yang sebelumnya di kolom `hadir` dianggap hadir bersama).
Di tab Rekap: kartu **Total Hadir** = Bersama + Mandiri, plus kartu terpisah untuk masing-masing.

## Mengubah / deploy ulang

Setelah mengubah `docs/index.html`:

```bash
git add -A && git commit -m "update" && git push
# GitHub Pages otomatis deploy ulang (1–2 menit)
```

## Keamanan

- `SUPABASE_ANON_KEY` di `docs/index.html` memang publik; RLS membatasi anon hanya INSERT.
- Policy RLS tabel `presensi`: `insert_for_all` (INSERT, anon + authenticated), `admin_read` (SELECT, authenticated), `admin_update` (UPDATE, authenticated), `admin_delete` (DELETE, authenticated).
- `SUPABASE_SERVICE_KEY` di `.env.local` **rahasia** — jangan pernah commit/dibagikan.
- Halaman rekap bisa dibuka secara UI oleh siapa pun (akan muncul panel login),
  tapi data hanya keluar dari Supabase setelah login admin berhasil.

## Batasan yang diketahui

- Kunci sesi (jam mulai) dicek di browser; orang teknis bisa memaksa kirim sesi yang belum dibuka.
- Tidak ada pembatasan "satu kiriman per SK per sesi" — duplikat dideteksi oleh `rekap.mjs`.
- Supabase free tier pause setelah 7 hari tanpa aktivitas; restore dari dashboard bila perlu.
