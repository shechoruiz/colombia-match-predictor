/**
 * Netlify Function that proxies ESPN's APIs for the Colombia Primera A season
 * (slug `col.1`). The browser cannot call ESPN directly (CORS + Akamai blocks),
 * so this server-side function isolates that change: the client only ever talks
 * to this function, which forwards to ESPN with a real browser User-Agent. No
 * keys, no rate limits — this is the new default (season 2026) data source.
 *
 * Two upstream hosts are supported (see the `host` param below):
 *   - `site`: https://site.api.espn.com/apis/site/v2/sports/soccer/col.1<path>
 *   - `core`: https://sports.core.api.espn.com/v2/sports/soccer/leagues/col.1<path>
 *
 * Uses the classic Netlify Functions v1 contract: a named `handler` that
 * returns `{ statusCode, headers, body }`. (A `default export` would run on
 * the newer v2 JS runtime, which only accepts a web-standard `Response`; the
 * v1 object shape requires the named handler — verified against
 * `netlify functions:serve`.)
 *
 * Request contract (built by src/infrastructure/espn/client.ts):
 *   GET /.netlify/functions/espn-proxy?path=/scoreboard&dates=20260710-20261010
 *   GET /.netlify/functions/espn-proxy?path=/teams/9761&host=core
 *
 * The `path` query param carries the ESPN API path (`/teams`, `/scoreboard`);
 * `host` selects the upstream host (`site` default | `core`). Every other query
 * param is forwarded verbatim to the selected upstream.
 */
export async function handler(event) {
  const queryStringParameters = event.queryStringParameters ?? {}
  const apiPath = String(queryStringParameters.path ?? '')
  const host = String(queryStringParameters.host ?? 'site')

  if (apiPath === '' || !apiPath.startsWith('/')) {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Missing or invalid "path" query param' }),
    }
  }

  if (host !== 'site' && host !== 'core') {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Invalid "host" query param (expected "site" or "core")' }),
    }
  }

  const baseUrl =
    host === 'core'
      ? 'https://sports.core.api.espn.com/v2/sports/soccer/leagues/col.1'
      : 'https://site.api.espn.com/apis/site/v2/sports/soccer/col.1'

  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(queryStringParameters)) {
    if (name !== 'path' && name !== 'host') params.set(name, value)
  }
  const query = params.toString()
  const url = `${baseUrl}${apiPath}${query === '' ? '' : `?${query}`}`

  let response
  try {
    response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  } catch {
    return {
      statusCode: 502,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'ESPN upstream unreachable' }),
    }
  }

  const body = await response.text()
  return {
    statusCode: response.status,
    headers: { 'Content-Type': 'application/json' },
    body,
  }
}