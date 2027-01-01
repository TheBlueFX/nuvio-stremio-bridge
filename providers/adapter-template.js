'use strict';

/*
 * Copy this file to providers/<your-provider-id>.js.
 *
 * Implement only sources you are authorized to access and redistribute.
 * The adapter receives:
 *   type: "movie" | "series"
 *   id: Stremio IMDb ID, e.g. "tt..."
 *   extra: Stremio episode metadata when available
 *
 * Return an array of:
 *   { name: "Provider", title: "1080p", url: "https://...", description?: "..." }
 *
 * Do not return page URLs, magnet links, local file paths, or non-HTTP protocols.
 */
async function getStreams(context) {
  // TODO: implement provider-specific search, matching and extraction.
  // Return [] until a legitimate direct media source has been resolved.
  return [];
}

module.exports = { getStreams };
