/**
 * Netlify Function that proxies ESPN's site API for the Colombia Primera A
 * season (slug `col.1`). The browser cannot call site.api.espn.com directly
 * (CORS + Akamai blocks), so this server-side function isolates that change:
 * the client only ever talks to this function, which forwards to ESPN with a
 * real browser User-Agent. No keys, no rate limits — this is the new default
 * (season 2026) data source.
 *
 * Uses the classic Netlify Functions v1 contract: a named `handler` that
 * returns `{ statusCode, headers, body }`. (A `default export` would run on
 * the newer v2 JS runtime, which only accepts a web-standard `Response`; the
 * v1 object shape requires the named handler — verified against
 * `netlify functions:serve`.)
 *
 * Request contract (built by src/infrastructure/espn/client.ts):
 *   GET /.netlify/functions/espn-proxy?path=/scoreboard&dates=20260710-20261010
 *
 * The `path` query param carries the ESPN API path (`/teams`, `/scoreboard`);
 * every other query param is forwarded verbatim to
 * https://site.api.espn.com/apis/site/v2/sports/soccer/col.1<path>.
 */
export async function handler(event) {
  const queryStringParameters = event.queryStringParameters ?? {}
  const apiPath = String(queryStringParameters.path ?? '')

  if (apiPath === '' || !apiPath.startsWith('/')) {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Missing or invalid "path" query param' }),
    }
  }

  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(queryStringParameters)) {
    if (name !== 'path') params.set(name, value)
  }
  const query = params.toString()
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/col.1${apiPath}${query === '' ? '' : `?${query}`}`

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