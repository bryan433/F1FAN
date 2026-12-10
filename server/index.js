require('dotenv').config();
const https = require('https');
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 10000;

// Inicialización de Supabase con Service Role (permisos de servidor)
const supabaseUrl = process.env.SUPABASE_URL || 'https://qwezxcafrurxmvevnlne.supabase.co';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const supabase = supabaseServiceKey ? createClient(supabaseUrl, supabaseServiceKey) : null;

// Configuración de CORS
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());

// Caché en memoria simple con TTL para cumplir RNF-02 (máx 30 req/min OpenF1)
const cache = new Map();
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutos

function getCached(key) {
  const item = cache.get(key);
  if (!item) return null;
  if (Date.now() > item.expiresAt) {
    cache.delete(key);
    return null;
  }
  return item.data;
}

function setCached(key, data, ttlMs = CACHE_TTL_MS) {
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function resolveSeason(req) {
  const raw = String(req.query?.season || '').trim();
  if (/^\d{4}$/.test(raw) && Number(raw) >= 1950) return raw;
  return String(new Date().getFullYear());
}

// 0. Ruta raíz de bienvenida
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'F1Fan Backend API activo en Render 🏎️',
    defaultSeason: String(new Date().getFullYear()),
    endpoints: {
      health: '/health',
      calendar: '/api/f1/calendar?season=2026',
      driversStandings: '/api/f1/standings/drivers?season=2026',
      constructorsStandings: '/api/f1/standings/constructors?season=2026',
      newsF1: '/api/news/f1?lang=es|en',
      syncFavoritos: '/api/favoritos/sync'
    }
  });
});

// 1. Health Check (Render y monitoreo)
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'f1fan-backend',
    timestamp: new Date().toISOString(),
    supabaseConnected: Boolean(supabase),
    cacheEntries: cache.size
  });
});

// 1b. Proxy con Caché para Calendario de Temporada (Jolpica)
app.get('/api/f1/calendar', async (req, res) => {
  const season = resolveSeason(req);
  const cacheKey = `calendar_${season}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return res.json({ source: 'cache', season, data: cached });
  }

  try {
    const response = await fetch(`https://api.jolpi.ca/ergast/f1/${season}.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    const races = json?.MRData?.RaceTable?.Races || [];
    setCached(cacheKey, races);
    res.json({ source: 'live', season, data: races });
  } catch (err) {
    res.status(502).json({ error: 'Error al consultar calendario en API externa', details: err.message });
  }
});

// 2. Proxy con Caché para Clasificación de Pilotos (Jolpica)
app.get('/api/f1/standings/drivers', async (req, res) => {
  const season = resolveSeason(req);
  const cacheKey = `standings_drivers_${season}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return res.json({ source: 'cache', season, data: cached });
  }

  try {
    const response = await fetch(`https://api.jolpi.ca/ergast/f1/${season}/driverStandings.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    const standings = json?.MRData?.StandingsTable?.StandingsLists?.[0]?.DriverStandings || [];
    setCached(cacheKey, standings);
    res.json({ source: 'live', season, data: standings });
  } catch (err) {
    res.status(502).json({ error: 'Error al consultar API externa', details: err.message });
  }
});

// 3. Proxy con Caché para Clasificación de Constructores (Jolpica)
app.get('/api/f1/standings/constructors', async (req, res) => {
  const season = resolveSeason(req);
  const cacheKey = `standings_constructors_${season}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return res.json({ source: 'cache', season, data: cached });
  }

  try {
    const response = await fetch(`https://api.jolpi.ca/ergast/f1/${season}/constructorStandings.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    const standings = json?.MRData?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings || [];
    setCached(cacheKey, standings);
    res.json({ source: 'live', season, data: standings });
  } catch (err) {
    res.status(502).json({ error: 'Error al consultar API externa', details: err.message });
  }
});

// 3b. F1 news RSS proxy (Motorsport.com). The browser build cannot read the feed directly
// because it sends no CORS headers. This is NOT an open proxy: it only fetches the
// whitelisted feed for each language and never a URL taken from the request.
const NEWS_FEEDS = Object.freeze({
  es: 'https://es.motorsport.com/rss/f1/news/',
  en: 'https://www.motorsport.com/rss/f1/news/',
});
const NEWS_ALLOWED_HOSTS = new Set(['es.motorsport.com', 'www.motorsport.com']);
const NEWS_CACHE_TTL_MS = 10 * 60 * 1000;
const NEWS_TIMEOUT_MS = 8000;
const NEWS_MAX_BYTES = 3 * 1024 * 1024;
const NEWS_MAX_REDIRECTS = 3;
const NEWS_USER_AGENT = 'F1FanBackend/1.0 (RSS reader)';
const newsInFlight = new Map();

// Uses the core https module: server/package.json declares no Node engine, so global fetch
// (Node 18+) is not guaranteed. One overall deadline covers redirects and the body download.
function fetchFeedXml(feedUrl) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let currentRequest = null;
    const finish = (error, body) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      if (error) {
        if (currentRequest) currentRequest.destroy();
        reject(error);
      } else {
        resolve(body);
      }
    };
    const deadline = setTimeout(() => finish(new Error(`Timeout after ${NEWS_TIMEOUT_MS} ms`)), NEWS_TIMEOUT_MS);

    const request = (url, redirectsLeft) => {
      let target;
      try { target = new URL(url); } catch { return finish(new Error('Invalid upstream URL')); }
      if (target.protocol !== 'https:' || !NEWS_ALLOWED_HOSTS.has(target.hostname)) {
        return finish(new Error('Upstream redirect outside the allowed feed hosts'));
      }
      currentRequest = https.get(target, {
        headers: {
          'User-Agent': NEWS_USER_AGENT,
          Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8',
        },
      }, res => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) return finish(new Error('Too many upstream redirects'));
          let next;
          try { next = new URL(res.headers.location, target).toString(); } catch { return finish(new Error('Invalid upstream redirect')); }
          return request(next, redirectsLeft - 1);
        }
        if (status < 200 || status >= 300) {
          res.resume();
          return finish(new Error(`Upstream HTTP ${status}`));
        }
        const chunks = [];
        let size = 0;
        res.on('data', chunk => {
          size += chunk.length;
          if (size > NEWS_MAX_BYTES) return finish(new Error('Upstream response too large'));
          chunks.push(chunk);
        });
        res.on('end', () => {
          const xml = Buffer.concat(chunks).toString('utf8');
          if (!/<rss[\s>]/i.test(xml) || !/<item[\s>]/i.test(xml)) {
            return finish(new Error('Upstream response is not an RSS feed with items'));
          }
          finish(null, xml);
        });
        res.on('error', error => finish(error));
      });
      currentRequest.on('error', error => finish(error));
    };
    request(feedUrl, NEWS_MAX_REDIRECTS);
  });
}

app.get('/api/news/f1', async (req, res) => {
  const rawLang = req.query.lang === undefined ? 'es' : req.query.lang;
  const lang = typeof rawLang === 'string' ? rawLang.trim().toLowerCase() : '';
  if (!Object.prototype.hasOwnProperty.call(NEWS_FEEDS, lang)) {
    return res.status(400).json({ error: 'Unsupported lang. Use "es" or "en".' });
  }

  const cacheKey = `news_f1_${lang}`;
  let xml = getCached(cacheKey);
  if (!xml) {
    try {
      // Concurrent cache misses share one upstream request.
      if (!newsInFlight.has(cacheKey)) {
        newsInFlight.set(cacheKey, fetchFeedXml(NEWS_FEEDS[lang])
          .then(body => { setCached(cacheKey, body, NEWS_CACHE_TTL_MS); return body; })
          .finally(() => newsInFlight.delete(cacheKey)));
      }
      xml = await newsInFlight.get(cacheKey);
    } catch (err) {
      return res.status(502).json({ error: `Could not fetch the news feed: ${err.message}` });
    }
  }

  res.set('Content-Type', 'application/xml; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=300');
  return res.send(xml);
});

// 4. Sincronización de Favoritos con Supabase
app.post('/api/favoritos/sync', async (req, res) => {
  if (!supabase) {
    return res.status(503).json({ error: 'Supabase no configurado en el servidor' });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Cabecera Authorization requerida' });
  }

  const token = authHeader.replace('Bearer ', '');
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);

  if (authError || !user) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }

  const { favoritos } = req.body;
  if (!Array.isArray(favoritos)) {
    return res.status(400).json({ error: 'Formato inválido: se espera lista de favoritos' });
  }

  try {
    // Inserta o actualiza favoritos asociados al usuario autenticado
    const rows = favoritos.map(f => ({
      usuario_id: user.id,
      item_id: String(f.id || f.item_id),
      tipo: f.tipo || 'piloto'
    }));

    const { data, error } = await supabase
      .from('favoritos')
      .upsert(rows, { onConflict: 'usuario_id,item_id,tipo' })
      .select();

    if (error) throw error;
    res.json({ success: true, count: data.length, synced: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al sincronizar favoritos', details: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`[F1Fan Backend] Servidor escuchando en el puerto ${PORT}`);
});

