'use strict';

// CTGMovies adapter for the Nuvio Bridge.
// Tries the same API hosts and request headers used by the Nuvio provider.
const TMDB_BASE = 'https://api.themoviedb.org/3';
const CTG_API_HOSTS = [
  // Public mobile mirror is reachable from cloud hosts; prefer it over the
  // Cockpit/BDIX endpoint, which may time out outside the local ISP network.
  'https://mobile.ctgmovies.com/api/v1',
  'https://cockpit.103.109.92.178.nip.io/api/v1',
  'https://ctgmovies.com/api/v1'
];
const CTG_SITE = 'https://ctgmovies.com';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const TIMEOUT_MS = 15000;

function errorSummary(error) {
  const cause = error && error.cause;
  const details = [
    error?.name,
    error?.message,
    cause?.code,
    cause?.message
  ].filter(Boolean);
  return details.join(' | ').slice(0, 300);
}

async function getJsonFromHost(base, path, params = {}) {
  const url = new URL(base + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept': 'application/json, text/plain, */*',
          'Accept-Language': 'en-US,en;q=0.9',
          'Referer': CTG_SITE + '/',
          'Origin': CTG_SITE
        },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${url.host}`);
      }
      const body = await response.text();
      try {
        return JSON.parse(body);
      } catch {
        throw new Error(`Non-JSON response from ${url.host}: ${body.slice(0, 120)}`);
      }
    } catch (error) {
      lastError = error;
      if (attempt === 0 && (!error.message.startsWith('HTTP 4') || error.message.startsWith('HTTP 429'))) {
        await new Promise(resolve => setTimeout(resolve, 300));
        continue;
      }
      break;
    }
  }
  throw lastError;
}

async function apiGet(path, params = {}) {
  const failures = [];
  for (const base of CTG_API_HOSTS) {
    try {
      return await getJsonFromHost(base, path, params);
    } catch (error) {
      const message = errorSummary(error);
      failures.push(`${new URL(base).host}: ${message}`);
      console.warn(`[CTGMovies] ${path} via ${new URL(base).host} failed: ${message}`);
    }
  }
  throw new Error(failures.join(' || ') || 'All CTG API hosts failed');
}

function parseStremioId(context) {
  const raw = String(context.id || '');
  const parts = raw.split(':');
  const imdbId = parts[0];
  const season = Number(context.extra?.season || parts[1] || 0) || null;
  const episode = Number(context.extra?.episode || parts[2] || 0) || null;
  return { imdbId, season, episode };
}

async function getTmdbItem(imdbId, type, apiKey) {
  if (!/^tt\d+$/.test(imdbId)) throw new Error('Expected an IMDb ID');
  const url = new URL(`${TMDB_BASE}/find/${encodeURIComponent(imdbId)}`);
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('external_source', 'imdb_id');
  const data = await getJsonFromHost(TMDB_BASE, `/find/${encodeURIComponent(imdbId)}`, {
    api_key: apiKey,
    external_source: 'imdb_id'
  });
  const list = type === 'series' ? data.tv_results : data.movie_results;
  const item = Array.isArray(list) ? list[0] : null;
  if (!item) return null;
  const date = type === 'series' ? item.first_air_date : item.release_date;
  return {
    id: item.id,
    title: type === 'series' ? (item.name || item.original_name) : (item.title || item.original_title),
    year: Number(String(date || '').slice(0, 4)) || null
  };
}

function normalizeTitle(value) {
  return String(value || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function resultItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  for (const key of ['results', 'movies', 'tv', 'anime', 'data']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function toCatalogItem(item, kind) {
  if (!item || typeof item !== 'object') return null;
  const title = item.title || item.name || item.english_title;
  const id = item.slug || item.id || item._id;
  if (!title || !id) return null;
  const itemType = kind === 'movies' ? 'movie' : kind === 'tv' ? 'series' : 'anime';
  const year = Number(item.year || String(item.release_date || item.first_air_date || '').slice(0, 4)) || null;
  return { id: String(id), title: String(title), year, kind, itemType };
}

async function searchCtg(title) {
  // Nuvio searches all three catalog endpoints regardless of the Stremio type.
  const routes = ['movies', 'tv', 'anime'];
  const responses = await Promise.all(routes.map(async route => {
    try {
      const data = await apiGet(`/${route}`, { search: title });
      return resultItems(data).map(item => toCatalogItem(item, route)).filter(Boolean);
    } catch (error) {
      console.warn(`[CTGMovies] search /${route} failed on every host: ${errorSummary(error)}`);
      return [];
    }
  }));
  return responses.flat();
}

function chooseMatch(items, tmdb, requestedType) {
  const target = normalizeTitle(tmdb.title);
  let best = null;
  let bestScore = -1;
  for (const item of items) {
    const candidate = normalizeTitle(item.title);
    if (!candidate) continue;
    let score = candidate === target ? 100 : candidate.includes(target) || target.includes(candidate) ? 55 : 0;
    if (tmdb.year && item.year === tmdb.year) score += 30;
    if (requestedType === 'series' && item.itemType === 'series') score += 10;
    if (requestedType === 'movie' && item.itemType === 'movie') score += 10;
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return bestScore >= 55 ? best : null;
}

async function getDetail(item) {
  const route = item.kind === 'movies' ? 'movies' : item.kind === 'tv' ? 'tv' : 'anime';
  return apiGet(`/${route}/${encodeURIComponent(item.id)}`);
}

function streamUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim(), CTG_SITE + '/');
    return /^https?:$/.test(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function makeStreams(links, title, year) {
  const seen = new Set();
  const streams = [];
  for (const link of links || []) {
    if (!link || link.broken === true) continue;
    const url = streamUrl(link.url || link.file || link.src || link.link);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const quality = String(link.quality || '').match(/(2160|1440|1080|720|576|480|360)p?/i)?.[0]
      || url.match(/(2160|1440|1080|720|576|480|360)p/i)?.[0]
      || 'Unknown';
    const language = String(link.language || 'en').toLowerCase();
    const langLabel = language.includes('hin') || language.includes('hindi')
      ? 'Hindi'
      : language.includes('ben') || language.includes('bangla')
        ? 'Bangla'
        : 'English';
    const source = String(link.group_source || link.source_display || 'Source').slice(0, 60);
    streams.push({
      name: `CTGMovies · ${quality} · ${langLabel}`,
      title: `${title}${year ? ` (${year})` : ''}\n${source}`,
      url,
      provider: 'ctgmovies',
      behaviorHints: {
        proxyHeaders: {
          request: {
            'User-Agent': USER_AGENT,
            'Referer': CTG_SITE + '/',
            'Origin': CTG_SITE
          }
        }
      }
    });
  }
  return streams;
}

async function getStreams(context) {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) {
    console.warn('[CTGMovies] TMDB_API_KEY is not configured');
    return [];
  }

  const type = context.type === 'series' ? 'series' : 'movie';
  const { imdbId, season, episode } = parseStremioId(context);
  if (type === 'series' && (!season || !episode)) return [];

  try {
    const tmdb = await getTmdbItem(imdbId, type, apiKey);
    if (!tmdb?.title) {
      console.log(`[CTGMovies] TMDB did not map IMDb ID ${imdbId}`);
      return [];
    }

    const catalog = await searchCtg(tmdb.title);
    const match = chooseMatch(catalog, tmdb, type);
    if (!match) {
      console.log(`[CTGMovies] no title match for ${tmdb.title}; catalog candidates: ${catalog.length}`);
      return [];
    }

    const detail = await getDetail(match);
    let links = [];
    if (type === 'series') {
      const episodes = Array.isArray(detail?.episodes) ? detail.episodes : [];
      const selected = episodes.find(ep =>
        Number(ep.season_number || ep.season || 1) === season &&
        Number(ep.episode_number || ep.episode || ep.absolute_number || 0) === episode
      );
      links = selected?.links || [];
    } else {
      links = detail?.links || [];
    }
    const streams = makeStreams(links, tmdb.title, tmdb.year);
    console.log(`[CTGMovies] ${tmdb.title}: matched ${match.kind}/${match.id}, ${streams.length} stream(s)`);
    return streams;
  } catch (error) {
    console.warn(`[CTGMovies] adapter failed: ${errorSummary(error)}`);
    return [];
  }
}

module.exports = { getStreams };
