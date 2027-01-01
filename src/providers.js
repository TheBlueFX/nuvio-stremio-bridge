'use strict';

const path = require('node:path');
const fs = require('node:fs');

const PROVIDER_DIR = path.join(__dirname, '..', 'providers');
const registryPath = path.join(PROVIDER_DIR, 'registry.json');
const registryDocument = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
const registry = new Map(registryDocument.providers.map(item => [item.id, item]));

function getProviderStatus(requestedIds) {
  const ids = requestedIds && requestedIds.length
    ? requestedIds
    : [...registry.keys()];

  return ids.map(id => {
    const metadata = registry.get(id);
    const file = path.join(PROVIDER_DIR, `${id}.js`);
    const exists = /^[a-z0-9_-]+$/i.test(id) &&
      file.startsWith(PROVIDER_DIR + path.sep) &&
      fs.existsSync(file);

    return {
      id,
      name: metadata ? metadata.name : id,
      known: !!metadata,
      adapterInstalled: exists,
      status: exists ? 'adapter-present' : 'not-ported',
      supportedTypes: metadata ? metadata.supportedTypes : [],
      formats: metadata ? metadata.formats : []
    };
  });
}

async function getStreams(context) {
  const output = [];

  for (const id of context.providers) {
    if (!/^[a-z0-9_-]+$/i.test(id)) continue;

    const file = path.join(PROVIDER_DIR, `${id}.js`);
    if (!file.startsWith(PROVIDER_DIR + path.sep) || !fs.existsSync(file)) {
      console.warn(`[provider] ${id}: adapter not ported; skipping`);
      continue;
    }

    try {
      const adapter = require(file);
      if (typeof adapter.getStreams !== 'function') {
        console.warn(`[provider] ${id}: missing getStreams(context) export`);
        continue;
      }

      const streams = await adapter.getStreams(context);
      if (Array.isArray(streams)) {
        output.push(...streams.map(s => ({ ...s, provider: s.provider || id })));
      }
    } catch (err) {
      console.warn(`[provider] ${id} failed: ${err.message}`);
    }
  }

  return output;
}

module.exports = { getStreams, getProviderStatus, registryDocument };
