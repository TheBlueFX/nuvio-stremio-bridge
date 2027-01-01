'use strict';

const { addonBuilder, serveHTTP } = require('stremio-addon-sdk');
const { getStreams } = require('./providers');

const PORT = Number(process.env.PORT || 7000);
const enabledProviders = (process.env.PROVIDERS || '')
  .split(',').map(x => x.trim()).filter(Boolean);

const manifest = {
  id: 'org.tawfiq.nuvio-bridge',
  version: '0.1.0',
  name: 'Nuvio Bridge (Adapter Host)',
  description: 'A private Stremio stream addon. Only configured, authorized provider adapters are queried.',
  resources: [{ name: 'stream', types: ['movie', 'series'] }],
  types: ['movie', 'series'],
  idPrefixes: ['tt'],
  catalogs: [],
  behaviorHints: { configurable: false, configurationRequired: false }
};

const builder = new addonBuilder(manifest);

builder.defineStreamHandler(async (args) => {
  if (!enabledProviders.length) return { streams: [] };

  try {
    const streams = await getStreams({
      type: args.type,
      id: args.id,
      extra: args.extra || {},
      providers: enabledProviders
    });

    // Keep only ordinary HTTP(S) media URLs. Do not accept arbitrary protocols.
    const safe = streams
      .filter(s => s && typeof s.url === 'string' && /^https?:\/\//i.test(s.url))
      .slice(0, 30)
      .map(s => ({
        name: String(s.name || s.provider || 'Provider').slice(0, 80),
        title: String(s.title || s.quality || 'Source').slice(0, 160),
        url: s.url,
        ...(s.behaviorHints ? { behaviorHints: s.behaviorHints } : {}),
        ...(s.description ? { description: String(s.description).slice(0, 300) } : {})
      }));

    return { streams: safe };
  } catch (err) {
    console.error('[stream handler]', err.message);
    return { streams: [] };
  }
});

serveHTTP(builder.getInterface(), { port: PORT });
console.log(`Nuvio Bridge listening on port ${PORT}`);
console.log(`Enabled adapters: ${enabledProviders.join(', ') || '(none)'}`);
