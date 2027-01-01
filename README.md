# Nuvio → Stremio Bridge (adapter scaffold)

This is a **working Stremio addon host**, not an automatic converter of Nuvio plugins.
It exposes the Stremio `stream` resource and loads only provider adapters that you
explicitly configure. Provider-specific search/extraction code still has to be
implemented and tested separately.

## Requirements

- Node.js 20+
- A cloud host that runs a persistent Node/Docker web service
- Provider adapters for sources you are authorized to access and redistribute

## Run locally

```bash
npm install
cp .env.example .env
# Edit PROVIDERS to list adapter filenames, e.g. PROVIDERS=example,another
npm start
```

Open `http://localhost:7000/manifest.json` and install that URL in Stremio.
The example adapter intentionally returns no streams.

## Add an adapter

1. Copy `providers/adapter-template.js` to `providers/<id>.js`.
2. Implement and export `async function getStreams(context)`.
3. Return only resolved HTTP(S) media URLs, with optional title/name/description.
4. Set `PROVIDERS=<id>` (comma-separated for multiple adapters).
5. Restart and test against known titles and episodes.

The adapter receives a Stremio IMDb ID and the request type. A provider may need
an IMDb-to-provider lookup, episode mapping, source extraction, request headers,
and subtitle handling. Those are provider-specific and cannot be inferred from
the Nuvio manifest alone.

## Deploy to Render

1. Push this project to a GitHub repository you control.
2. In Render, create **New → Blueprint** and select the repository.
3. Render reads `render.yaml` and builds the Docker service.
4. In the service environment, set `PROVIDERS` to your chosen adapter IDs.
5. After deployment, open `https://YOUR-SERVICE.onrender.com/manifest.json`.
6. In Stremio, choose **Add addon** and paste that manifest URL.

Use a persistent web service, not a static-site deployment. The public URL is
reachable by anyone who obtains it; do not add private credentials to source
control. For a private/personal deployment, add authentication or a secret URL
path before sharing the endpoint. Do not publish it in an addon catalog.

## Current limitations

- No Nuvio provider code is bundled or copied.
- The placeholder adapter returns no streams.
- Catalog/search and subtitle resources are not implemented.
- Some Nuvio providers may depend on React Native APIs, app-specific storage,
  device fingerprints, or native extractors and may need a substantial rewrite.
- Stremio can play only media URLs and formats its player supports; a provider
  returning a webpage is not enough.

## Protocol and SDK

Built on the official `stremio-addon-sdk`. See:
https://stremio.github.io/stremio-addon-sdk/
https://stremio.github.io/stremio-addon-sdk/protocol.html
