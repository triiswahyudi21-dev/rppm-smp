/**
 * Vercel Serverless Function: /api/gemini
 * Lokasi file wajib: api/gemini.js (huruf kecil semua, di dalam folder "api").
 *
 * Fungsi ini bertindak sebagai proxy aman antara aplikasi index.html di browser
 * dan Google Gemini REST API, sehingga mode "Gemini Langsung" berjalan lancar
 * di Vercel tanpa mengekspos API Key ke publik.
 *
 * Pengaturan wajib di Dashboard Vercel:
 * 1. Buka Settings -> Environment Variables
 * 2. Tambahkan Key: GEMINI_API_KEY (isi API Key dari Google AI Studio)
 * 3. Centang Production & Preview -> Save
 * 4. Lakukan Redeploy satu kali agar variabel terbaca.
 */

const ALLOWED_MODELS = new Set([
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image'
]);

const UPSTREAM_TIMEOUT_MS = 55000;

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
  return String(model || 'gemini-3-flash-preview')
    .trim()
    .replace(/^models\//i, '');
}

function readRawStream(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function parseRequestBody(req) {
  if (req.body !== undefined && req.body !== null) {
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

  try {
    const raw = await readRawStream(req);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return res.status(204).end();
  }

  const apiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();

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

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return res.status(405).json({
      error: { message: 'Metode tidak diizinkan. Gunakan POST untuk memanggil Gemini AI.' }
    });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({
      error: { message: 'Akses ditolak: permintaan bukan berasal dari domain aplikasi.' }
    });
  }

  if (!apiKey) {
    return res.status(500).json({
      error: {
        message: 'GEMINI_API_KEY belum diatur di Settings -> Environment Variables pada dashboard Vercel Anda. Setelah menambahkan, lakukan Redeploy.'
      }
    });
  }

  const requestedModel = getRequestedModel(req);
  if (!ALLOWED_MODELS.has(requestedModel)) {
    return res.status(400).json({
      error: { message: `Model "${requestedModel}" tidak diizinkan oleh proxy server.` }
    });
  }

  const payload = await parseRequestBody(req);
  if (!payload || !Array.isArray(payload.contents) || payload.contents.length === 0) {
    return res.status(400).json({
      error: { message: 'Payload tidak valid: field "contents" wajib berupa array yang tidak kosong.' }
    });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(requestedModel)}:generateContent`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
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
          message: 'Permintaan ke Gemini AI melebihi batas waktu server (55 detik). Silakan coba lagi atau kurangi jumlah pertemuan/gambar dalam sekali generate.'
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
