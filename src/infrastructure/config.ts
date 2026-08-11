/**
 * Environment configuration for upstream adapters.
 *
 * Keys are read ONLY from process.env under NON-VITE_ names (`API_FOOTBALL_KEY`,
 * `THESPORTSDB_KEY`) so Vite never injects them into the public bundle (key
 * hygiene requirement). The data source preference is not a secret, so it may
 * live in the browser bundle: read via `VITE_DATA_SOURCE` in the browser and
 * `DATA_SOURCE` under Node. In the browser `process` is undefined, so secret
 * keys are always undefined there and the DI layer never sees them.
 */
export type DataSourceKind = 'espn' | 'api-football' | 'mock'

export interface ApiConfig {
  apiFootballKey: string | undefined
  theSportsDbKey: string | undefined
  dataSource?: DataSourceKind
}

export function loadApiConfig(): ApiConfig {
  return {
    apiFootballKey: readEnvValue('API_FOOTBALL_KEY'),
    theSportsDbKey: readEnvValue('THESPORTSDB_KEY'),
    dataSource: readDataSource(),
  }
}

/** Unknown values are ignored so the DI layer keeps its default. */
export function readDataSource(): DataSourceKind | undefined {
  const raw = typeof process === 'undefined' ? import.meta.env.VITE_DATA_SOURCE : process.env.DATA_SOURCE
  if (raw === 'espn' || raw === 'api-football' || raw === 'mock') return raw
  return undefined
}

function readEnvValue(name: string): string | undefined {
  if (typeof process === 'undefined') return undefined
  const value = process.env[name]
  return value === '' ? undefined : value
}