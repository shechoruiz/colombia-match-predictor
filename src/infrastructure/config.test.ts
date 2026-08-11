import { afterEach, describe, expect, it } from 'vitest'
import { loadApiConfig, readDataSource } from './config'

describe('loadApiConfig', () => {
  afterEach(() => {
    delete process.env.API_FOOTBALL_KEY
    delete process.env.THESPORTSDB_KEY
    delete process.env.DATA_SOURCE
  })

  it('reads the non-VITE key names from the environment', () => {
    process.env.API_FOOTBALL_KEY = 'abc'
    process.env.THESPORTSDB_KEY = 'xyz'
    expect(loadApiConfig()).toEqual({
      apiFootballKey: 'abc',
      theSportsDbKey: 'xyz',
      dataSource: undefined,
    })
  })

  it('treats a blank key as not configured', () => {
    process.env.API_FOOTBALL_KEY = ''
    expect(loadApiConfig().apiFootballKey).toBeUndefined()
  })

  it('reads DATA_SOURCE from the environment', () => {
    process.env.DATA_SOURCE = 'espn'
    expect(loadApiConfig().dataSource).toBe('espn')
  })

  it('ignores an unknown DATA_SOURCE value', () => {
    process.env.DATA_SOURCE = 'nba'
    expect(loadApiConfig().dataSource).toBeUndefined()
  })

  it('returns undefined keys when nothing is set', () => {
    expect(loadApiConfig()).toEqual({
      apiFootballKey: undefined,
      theSportsDbKey: undefined,
      dataSource: undefined,
    })
  })
})

describe('readDataSource', () => {
  afterEach(() => {
    delete process.env.DATA_SOURCE
  })

  it('accepts any of the supported source kinds', () => {
    for (const kind of ['espn', 'api-football', 'mock'] as const) {
      process.env.DATA_SOURCE = kind
      expect(readDataSource()).toBe(kind)
    }
  })
})