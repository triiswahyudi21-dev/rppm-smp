/**
 * Vercel Serverless Function: /api/gemini
 * File path wajib: api/gemini.js (tanpa spasi, huruf kecil semua).
 *
 * Fungsi ini menjadi jembatan (proxy) aman antara file index.html di browser
 * dengan Google Gemini REST API agar mode "Gemini Langsung" tetap bekerja
 * di Vercel tanpa mengekspos API Key kepada pengguna.
 *
 * Konfigurasi wajib di Dashboard Vercel:
 * Settings -> Environment Variables -> GEMINI_API_KEY = <API Key dari Google AI Studio>
 * Setelah menambahkan variable, lakukan Redeploy sekali.
 */

// Daftar model Gemini yang diizinkan sesuai kebutuhan aplikasi index.html
const ALLOWED_MODELS = new Set([
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image'
]);

// Batas waktu permintaan ke Gemini API (55 detik, sedikit di bawah maxDuration 60 detik Vercel)
const UPSTREAM_TIMEOUT_MS = 55000;

/**
 * Memastikan permintaan POST berasal dari domain aplikasi sendiri (same-origin)
 * agar kuota GEMINI_API_KEY milik Anda tidak disalahgunakan situs pihak ketiga.
 */
function isAllowedOrigin(req) {
  const origin = req.headers?.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const rawHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (!rawHost) return true;
    return originHost === rawHost;
  } catch (err) {
    return false;
  }
}

/**
 * Membaca nama model dari query string (?model=...) dengan fallback parsing URL manual.
 */
function getRequestedModel(req) {
  let model = req.query?.model;
  if (!model && req.url) {
    try {
      const parsedUrl = new URL(req.url, 'http://localhost');
      model = parsedUrl.searchParams.get('model');
    } catch (err) {
      model = '';
    }
  }
  return String(model || 'gemini-3-flash-preview').trim();
}

/**
 * Membaca dan memvalidasi body JSON dari permintaan Vercel secara aman
 * (mendukung format object, Buffer UTF-8, maupun string JSON).
 */
function parseRequestBody(req) {
  if (!req.body) return null;
  if (Buffer.isBuffer(req.body)) {
    try {
      return JSON.parse(req.body.toString('utf8'));
    } catch (err) {
      return null;
    }
  }
  if (typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch (err) {
      return null;
    }
  }
  return null;
}

/**
 * Handler utama Vercel Serverless Function (CommonJS agar tidak memerlukan package.json).
 */
module.exports = async function handler(req, res) {
  // Header keamanan dasar dan cegah caching respons API
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // Tangani preflight OPTIONS
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return res.status(204).end();
  }

  // Ambil API Key secara rahasia dari Environment Variables Vercel (pangkas spasi berlebih)
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();

  // Endpoint cek kesehatan (GET /api/gemini) agar mudah mengecek status deploy di browser
  if (req.method === 'GET') {
    return res.status(200).json({
      status: 'ok',
      endpoint: '/api/gemini',
      apiKeyConfigured: Boolean(apiKey),
      allowedModels: Array.from(ALLOWED_MODELS),
      message: apiKey
        ? 'Proxy Gemini aktif dan GEMINI_API_KEY terdeteksi.'
        : 'Proxy Gemini aktif, tetapi GEMINI_API_KEY belum diatur di Environment Variables Vercel.'
    });
  }

  // Tolak metode HTTP selain GET, POST, dan OPTIONS
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return res.status(405).json({
      error: { message: 'Metode tidak diizinkan. Gunakan POST untuk memanggil Gemini AI.' }
    });
  }

  // Batasi akses POST hanya dari domain Vercel Anda sendiri
  if (!isAllowedOrigin(req)) {
    return res.status(403).json({
      error: { message: 'Akses ditolak: permintaan bukan berasal dari domain aplikasi.' }
    });
  }

  // Pastikan API Key sudah dipasang di Vercel
  if (!apiKey) {
    return res.status(500).json({
      error: {
        message: 'GEMINI_API_KEY belum diatur di Settings > Environment Variables pada dashboard Vercel Anda. Setelah menambahkan, lakukan Redeploy.'
      }
    });
  }

  // Validasi nama model agar endpoint tidak disalahgunakan
  const requestedModel = getRequestedModel(req);
  if (!ALLOWED_MODELS.has(requestedModel)) {
    return res.status(400).json({
      error: { message: `Model "${requestedModel}" tidak diizinkan oleh proxy server.` }
    });
  }

  // Validasi payload sesuai format Gemini REST API
  const payload = parseRequestBody(req);
  if (!payload || !Array.isArray(payload.contents) || payload.contents.length === 0) {
    return res.status(400).json({
      error: { message: 'Payload tidak valid: field "contents" wajib berupa array yang tidak kosong.' }
    });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(requestedModel)}:generateContent`;

  // Siapkan pembatas waktu (AbortController) agar timeout mengembalikan JSON yang rapi
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    // Teruskan permintaan ke Gemini API menggunakan header x-goog-api-key (tidak muncul di URL log)
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    const rawText = await upstream.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch (parseErr) {
      data = {
        error: {
          message: rawText || `Respons server Gemini tidak valid (HTTP ${upstream.status}).`
        }
      };
    }

    return res.status(upstream.status).json(data);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return res.status(504).json({
        error: {
          message: 'Permintaan ke Gemini AI melebihi batas waktu server (55 detik). Silakan coba lagi atau kurangi jumlah pertemuan/gambar sekali generate.'
        }
      });
    }
    return res.status(502).json({
      error: {
        message: `Gagal menghubungi Gemini API dari server Vercel: ${err.message || 'Kesalahan jaringan'}`
      }
    });
  } finally {
    clearTimeout(timeoutId);
  }
};