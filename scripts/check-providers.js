'use strict';

const fs = require('node:fs');
const path = require('node:path');

const registryPath = path.join(__dirname, '..', 'providers', 'registry.json');
const doc = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
const ids = new Set();
const errors = [];

for (const provider of doc.providers) {
  if (!provider.id || !/^[a-z0-9_-]+$/i.test(provider.id)) {
    errors.push(`Invalid provider id: ${provider.id}`);
  }
  if (ids.has(provider.id)) errors.push(`Duplicate provider id: ${provider.id}`);
  ids.add(provider.id);
}

if (doc.count !== doc.providers.length) {
  errors.push(`Registry count mismatch: count=${doc.count}, actual=${doc.providers.length}`);
}

const installed = doc.providers.filter(p =>
  fs.existsSync(path.join(__dirname, '..', 'providers', `${p.id}.js`))
);

console.log(`Registry: ${doc.providers.length} providers`);
console.log(`Adapters present: ${installed.length}`);
console.log(`Adapters still to port: ${doc.providers.length - installed.length}`);

if (errors.length) {
  errors.forEach(e => console.error(e));
  process.exit(1);
}
