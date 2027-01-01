'use strict';

// CTGMovies adapter for the Nuvio Bridge.
// Uses TMDB's public find endpoint to map Stremio IMDb IDs, then CTGMovies' JSON API.
const TMDB_BASE = 'https://api.themoviedb.org/3';
const CTG_API = 'https://cockpit.103.109.92.178.nip.io/api/v1';
const CTG_SITE = 'https://ctgmovies.com';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const TIMEOUT_MS = 12000;

async function getJson(url, headers = {}) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept': 'application/json',
      'Accept-Language': 'en',
      ...headers
    },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  return response.json();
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
  const data = await getJson(url.toString());
  const list = type === 'series' ? data.tv_results : data.movie_results;
  const item = Array.isArray(list) ? list[0] : null;
  if (!item) return null;
  return {
    id: item.id,
    title: type === 'series' ? (item.name || item.original_name) : (item.title || item.original_title),
    year: Number(String(type === 'series' ? item.first_air_date : item.release_date).slice(0, 4)) || null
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

async function searchCtg(title, requestedType) {
  const routes = requestedType === 'series'
    ? ['tv', 'anime']
    : ['movies', 'anime'];
  const responses = await Promise.all(routes.map(async route => {
    const url = new URL(`${CTG_API}/${route}`);
    url.searchParams.set('search', title);
    try {
      const data = await getJson(url.toString(), { Referer: `${CTG_SITE}/` });
      return resultItems(data).map(item => toCatalogItem(item, route)).filter(Boolean);
    } catch (error) {
      console.warn(`[CTGMovies] search /${route} failed: ${error.message}`);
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
  const url = `${CTG_API}/${route}/${encodeURIComponent(item.id)}`;
  return getJson(url, { Referer: `${CTG_SITE}/` });
}

function streamUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim(), `${CTG_SITE}/`);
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
            'Referer': `${CTG_SITE}/`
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
    if (!tmdb?.title) return [];

    const catalog = await searchCtg(tmdb.title, type);
    const match = chooseMatch(catalog, tmdb, type);
    if (!match) {
      console.log(`[CTGMovies] no title match for ${tmdb.title}`);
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
    return makeStreams(links, tmdb.title, tmdb.year);
  } catch (error) {
    console.warn(`[CTGMovies] adapter failed: ${error.message}`);
    return [];
  }
}

module.exports = { getStreams };
