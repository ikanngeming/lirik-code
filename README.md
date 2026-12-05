# Lirik Code Studio

Website pembuat video lirik bergaya kode editor VS Code tema gelap (vertikal `9:16`, `1080x1920`, `30fps`) yang berjalan 100% di browser dan siap di-deploy ke **Vercel**.

## Fitur Utama

- **7 Bahasa Pemrograman**: TypeScript, JavaScript, Python, PHP, C++, Rust, dan Bash — masing-masing dengan ikon tab, generator pola sintaks beragam per-kata, dan syntax highlighting sendiri.
- **Auto Lirik Per-Kata dari File Lagu**: unggah MP3/WAV lalu klik **Auto Lirik Per-Kata** (menggunakan Groq Whisper atau OpenAI Whisper lewat API Route Vercel), atau unggah/tempel file `.lrc` secara manual.
- **Atur Titik Mulai & Berhenti Video**: pilih baris/kata berhenti langsung dari daftar lirik; akhir video otomatis menutup blok kode, menggelap halus, dan mengecilkan musik perlahan.
- **Kamera 3D Makro & Glow**: perspektif 3D bergerak kontinu, tracking kursor di tengah layar, depth of field, refleksi halus, popup IntelliSense, dan intro animasi (`@author ikanngeming`, bunga, ikan, kucing & rubah).
- **Toggle ON/OFF Hewan Berjalan**: nyalakan atau matikan animasi kucing, kelinci, dan rubah yang berjalan di atas lirik aktif.
- **Export MP4 Langsung di Browser**: menggunakan WebCodecs (`H.264` + `AAC`) + `mp4-muxer`, cepat dan tanpa server render berbayar.

## Menjalankan Lokal

```bash
npm install
npm run dev
```

## Deploy ke Vercel

1. Import repositori GitHub ini di [vercel.com](https://vercel.com).
2. (Opsional) Tambahkan `GROQ_API_KEY` (atau `OPENAI_API_KEY`) di **Settings > Environment Variables** agar fitur **Auto Lirik Per-Kata** aktif.
3. Klik **Deploy**.
