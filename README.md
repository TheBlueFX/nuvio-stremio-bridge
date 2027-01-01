# Nuvio → Stremio Bridge

This project is a Stremio addon host and a tracked registry for the Nuvio All-in-One provider collection.

## Important status

The upstream Nuvio manifest currently lists 66 providers. Their metadata is recorded in `providers/registry.json`. **Registry entries are not working Stremio adapters.** Nuvio providers use provider-specific search, mapping, extraction, and sometimes app-specific runtime logic. Each one must be ported and tested before it can return playable Stremio streams.

At this stage, the repository contains the adapter host and provider inventory, not 66 completed integrations. A provider is considered installed only when a matching `providers/<id>.js` adapter exists and exports `getStreams(context)`.

## Adapter contract

Each adapter exports:

```js
async function getStreams(context) {
  // context.type: "movie" or "series"
  // context.id: Stremio ID, commonly an IMDb ID with optional episode info
  // context.extra: Stremio request extras
  return [
    {
      name: "Provider name",
      title: "1080p",
      url: "https://example.invalid/path/to/stream.m3u8"
    }
  ];
}
module.exports = { getStreams };
```

Only resolved HTTP(S) media URLs are passed back to Stremio. A provider returning a webpage, an unresolved embed, or a download page is not a playable stream.

## Configure adapters

Set the Render environment variable `PROVIDERS` to a comma-separated list of adapter IDs that actually exist, for example:

```
PROVIDERS=example
```

Do not enable IDs just because they appear in the registry. Missing adapters are skipped and logged.

## Validate

Run:

```bash
npm install
npm run check
```

The check reports the registry size, adapter files present, and how many provider adapters remain to be ported.

## Deploy

The Render service uses the repository's Dockerfile and `render.yaml`. After a deployment, verify:

- `https://YOUR-SERVICE.onrender.com/manifest.json` returns the Stremio manifest.
- The Render logs show which adapter IDs are enabled.
- Stremio requests for a known title produce streams only when a real adapter is installed and configured.

## Compatibility and security

Some Nuvio providers may rely on mobile-only APIs, cookies, tokens, device state, or provider-specific extractors. These require individual compatibility work and must not be guessed from the manifest. Keep credentials in Render environment variables, never in Git. Do not bypass DRM, authentication, or access controls. Use only sources you are authorized to access.

## CTGMovies adapter (initial)

The first CTGMovies adapter is in `providers/ctgmovies.js`. It maps Stremio IMDb IDs through TMDB's `/find/{imdb_id}` endpoint, searches CTGMovies, and returns HTTP(S) stream URLs for the selected movie or episode.

Configure these Render environment variables:

- `PROVIDERS=ctgmovies`
- `TMDB_API_KEY` = your own TMDB API key

Do not commit the TMDB key to GitHub or paste it into chat. In Render, open your service, choose **Environment**, add/update the variables, save, and redeploy.

This is an initial adapter, not yet a verified guarantee that CTGMovies is returning playable sources. The upstream API can change, and a title can fail to match. Check the Render logs for `[CTGMovies]` messages while testing. Series requests require Stremio to send season and episode numbers in the standard series ID or extra fields.
