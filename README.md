# Lirik Code Studio

Website pembuat video lirik bergaya kode editor VS Code tema gelap (vertikal `9:16`, `1080x1920`, `30fps`) yang berjalan **100% di browser tanpa AI dan tanpa API key**, siap deploy gratis di **Vercel**.

## Fitur Utama

- **Export Video MP4 di Browser (Canvas + WebCodecs H.264 + AAC)**: cepat, gratis, tanpa server render, dan menyertakan audio fade-out di akhir video.
- **7 Bahasa Pemrograman**: TypeScript, JavaScript, Python, PHP, C++, Rust, dan Bash.
- **Lirik Per-Kata Tanpa AI**: unggah/tempel file `.lrc` per-kata atau gunakan fitur **Tap-Sync Per-Kata** (putar lagu lalu tekan `Spasi` mengikuti vokal).
- **Atur Titik Mulai & Berhenti Video**: pilih baris mulai dan berhenti langsung dari daftar lirik; akhir video otomatis menutup blok kode, menggelap halus, dan mengecilkan musik perlahan.
- **Kamera 3D, Glow, Intro & ON/OFF Hewan Berjalan**: perspektif 3D bergerak kontinu, glow lirik terang, refleksi halus, popup IntelliSense, intro `@author ikanngeming`, serta toggle ON/OFF kucing, kelinci, dan rubah di atas lirik.

## Menjalankan Lokal

```bash
npm install
npm run dev
```

## Deploy ke Vercel

1. Import repositori `ikanngeming/lirik-code` di [vercel.com](https://vercel.com).
2. Klik **Deploy** (tidak perlu Environment Variables atau API key).
