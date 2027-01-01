'use strict';

const path = require('node:path');
const fs = require('node:fs');

const PROVIDER_DIR = path.join(__dirname, '..', 'providers');

async function getStreams(context) {
  const output = [];

  for (const id of context.providers) {
    // Prevent path traversal and only load local adapter modules.
    if (!/^[a-z0-9_-]+$/i.test(id)) continue;

    const file = path.join(PROVIDER_DIR, `${id}.js`);
    if (!file.startsWith(PROVIDER_DIR + path.sep) || !fs.existsSync(file)) {
      console.warn(`[provider] Adapter not found: ${id}`);
      continue;
    }

    try {
      const adapter = require(file);
      if (typeof adapter.getStreams !== 'function') {
        console.warn(`[provider] ${id} has no getStreams() export`);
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

module.exports = { getStreams };
