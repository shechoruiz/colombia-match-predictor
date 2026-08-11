/**
 * Minimal typed fetch wrapper for the ESPN proxy Netlify Function. All
 * upstream traffic to site.api.espn.com goes through `espn-proxy` (the
 * browser is blocked by CORS/Akamai; the function forwards with a browser
 * User-Agent and hides the API change in one place). Transport failures map
 * to a typed ApiError (guía §13). ESPN needs no key and has no rate-limit
 * response to special-case, so any HTTP error is an ApiError.
 */
import { ApiError } from '../../domain/errors'

export const ESPN_PROXY_BASE_URL = '/.netlify/functions/espn-proxy'

export type EspnHost = 'site' | 'core'

export interface EspnClient {
  /**
   * GET the ESPN API `path` (e.g. `/teams`) with query params via the proxy.
   * `host` selects which ESPN host the proxy forwards to (`site` default).
   */
  get(path: string, params?: Record<string, string>, host?: EspnHost): Promise<unknown>
}

export function createEspnClient(): EspnClient {
  return {
    async get(path, params = {}, host = 'site') {
      const search = new URLSearchParams()
      search.set('path', path)
      for (const [name, value] of Object.entries(params)) search.set(name, value)
      if (host === 'core') search.set('host', 'core')

      let response: Response
      try {
        response = await fetch(`${ESPN_PROXY_BASE_URL}?${search.toString()}`)
      } catch {
        throw new ApiError(`ESPN proxy request to ${path} failed`)
      }
      assertSuccessfulHttp(response, path)
      return response.json()
    },
  }
}

function assertSuccessfulHttp(response: Response, path: string): void {
  if (response.ok) return
  throw new ApiError(`ESPN proxy request to ${path} failed with HTTP ${response.status}`)
}