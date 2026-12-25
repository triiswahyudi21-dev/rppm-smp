================================================================
PANDUAN DEPLOY VERCEL: RPPM DEEP LEARNING SMP | CP 046 + GEMINI
================================================================

1. ISI PAKET ZIP INI (STRUKTUR SUDAH BENAR)
----------------------------------------------------------------
- index.html        (Aplikasi utama; sudah berisi template tertanam)
- vercel.json       (Konfigurasi fungsi Vercel - huruf "j", tanpa BOM)
- README.txt        (Panduan ini)
- api/gemini.js     (Proxy aman ke Google Gemini REST API)

2. LANGKAH DEPLOY KE GITHUB & VERCEL (4 LANGKAH)
----------------------------------------------------------------
Langkah 1: Ekstrak file ZIP ini ke satu folder di komputer Anda.
Langkah 2: Upload SEMUA ISI folder hasil ekstrak (index.html,
           vercel.json, README.txt, dan folder api/) langsung ke
           halaman utama repositori GitHub Anda (jangan sampai
           terbungkus subfolder lagi).
Langkah 3: Buka vercel.com -> Add New -> Project -> pilih repo
           GitHub tersebut -> Framework Preset: Other -> Deploy.
Langkah 4: Buka Settings -> Environment Variables di proyek Vercel:
           - Key   : GEMINI_API_KEY
           - Value : (API Key dari Google AI Studio)
           - Centang: Production dan Preview -> Save.
           - Buka tab Deployments -> klik (...) -> Redeploy sekali.

3. CARA CEK STATUS PROXY
----------------------------------------------------------------
Kunjungi: https://NAMA-PROYEK-ANDA.vercel.app/api/gemini
atau klik tombol "Cek Status Proxy /api/gemini" di menu 01 aplikasi.
Hasil berhasil:
- "status": "ok"
- "apiKeyConfigured": true

4. CATATAN JIKA HANYA INGIN UPLOAD 1 FILE (index.html)
----------------------------------------------------------------
Anda tetap bisa menjalankan aplikasi dengan hanya 1 file index.html:
buka menu "01. Identitas & AI" -> ubah Mode Koneksi AI menjadi
"API Key Pribadi" -> masukkan API Key Gemini pribadi Anda.
