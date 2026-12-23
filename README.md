# SatuRT — Web App (`Supabase` + `Vercel` / `Cloudflare Pages`)

Versi statis *zero-build* siap deploy ke **Vercel** (atau **Cloudflare Pages**) dengan backend **Supabase** (PostgreSQL + Auth + Storage + Row Level Security) dan dukungan penuh **PWA** (*Add to Home Screen* di HP warga).

> Folder [`gas/`](../gas/) tetap utuh dan tidak diubah. Folder `web/` ini berdiri sendiri.

## Struktur Folder `web/`
- `index.html` — Aplikasi SatuRT lengkap (14 modul MVP, UI terbaru, SVG vektor tajam, Lucide icons, PWA).
- `config.js` — Konfigurasi publik `SUPABASE_URL` & `SUPABASE_ANON_KEY` (selama kosong, berjalan dalam mode pratinjau lokal).
- `supabase-adapter.js` — Adapter *drop-in* yang menghubungkan seluruh aksi SatuRT ke Supabase JS v2.
- `manifest.json`, `icon.svg`, `sw.js` — Konfigurasi PWA.
- `vercel.json` — Konfigurasi header & clean URL Vercel.
- `supabase/schema.sql` — Skema 18 tabel PostgreSQL + RLS multi-role + helper `verify_document_public` + Storage bucket `saturt-attachments` + seed awal (`roles`, `settings`, `facilities`).
- `supabase/functions/admin-reset-password/index.ts` — Edge Function opsional untuk fitur Ketua RT / Admin reset password warga ke password default sementara.

---

## Panduan Deploy Gratis (±10 Menit)

### 1. Buat Project Supabase (Gratis)
1. Buka https://supabase.com → **New Project** → pilih region terdekat (`Singapore / ap-southeast-1`).
2. Buka menu **SQL Editor** → **New query**.
3. Salin seluruh isi [`supabase/schema.sql`](supabase/schema.sql) → klik **Run**.
4. *(Opsional agar daftar langsung masuk tanpa verifikasi email):* buka **Authentication → Providers → Email** → matikan **Confirm email** → **Save**.
5. Buka **Project Settings → API**, salin:
   - **Project URL**
   - **anon / publishable key** *(JANGAN pernah menaruh `service_role` key di `config.js`!)*

### 2. Isi `config.js`
Buka [`config.js`](config.js) lalu tempel nilai publik dari langkah 1:
```js
window.SATURT_CONFIG = {
  SUPABASE_URL: 'https://xxxxx.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIs...',
  STORAGE_BUCKET: 'saturt-attachments'
};
```

### 3. Deploy ke Vercel (Gratis)
- **Cara termudah:** unggah folder `web/` ke repository GitHub → buka https://vercel.com → **Add New Project** → pilih repo → set **Root Directory** ke `web` → **Deploy** (tanpa perintah build).
- *(Alternatif bebas komersial:* unggah folder `web/` langsung ke **Cloudflare Pages**.)*
- Hasil link bersih: `https://nama-project.vercel.app` (atau hubungkan domain `.my.id` sendiri di menu **Settings → Domains**).

### 4. Jadikan Akun Pertama sebagai Ketua RT / Admin
1. Buka web app yang sudah di-deploy → klik tab **Daftar Warga** → daftarkan akun email Anda sendiri.
2. Di Supabase **SQL Editor**, jalankan:
```sql
insert into public.user_roles (email, role_id)
values ('emailanda@gmail.com', 'ketua_rt'),
       ('emailanda@gmail.com', 'sekretaris'),
       ('emailanda@gmail.com', 'bendahara')
on conflict (email, role_id) do nothing;
```
3. Muat ulang halaman — akun Anda langsung memperoleh akses penuh Ketua RT + Pengurus!

### 5. *(Opsional)* Aktifkan Reset Password Admin di Supabase
Jika ingin tombol **Reset Password** di `Detail Warga` langsung mengubah password warga ke password default sementara, deploy Edge Function berikut via Supabase CLI:
```bash
supabase functions deploy admin-reset-password
```

---

## Catatan Penting Free Tier
- **Supabase Free** otomatis *pause* jika **7 hari penuh** tidak ada aktivitas (data aman, bisa di-resume 1 klik di dashboard).
- **Vercel Hobby** ditujukan untuk proyek non-komersial/komunitas pribadi. Jika kelak dikomersialkan ke banyak RT, gunakan **Cloudflare Pages**.
- Untuk mencegah ukuran lampiran cepat penuh, sarankan warga mengunggah foto KTP/KK di bawah `500 KB` (batas bucket diset `2 MB` per file).
