import { describe, expect, it, beforeEach } from 'vitest'
import { createDataSources, selectDataSourceKind } from './di'

describe('selectDataSourceKind', () => {
  it('prefers an explicit dataSource over the key and the defaults', () => {
    expect(selectDataSourceKind({ apiFootballKey: 'k', theSportsDbKey: undefined, dataSource: 'mock' })).toBe('mock')
    expect(selectDataSourceKind({ apiFootballKey: undefined, theSportsDbKey: undefined, dataSource: 'espn' })).toBe('espn')
    expect(
      selectDataSourceKind({ apiFootballKey: 'k', theSportsDbKey: undefined, dataSource: 'api-football' }),
    ).toBe('api-football')
  })

  it('selects API-Football when a key is configured and no dataSource is set', () => {
    expect(selectDataSourceKind({ apiFootballKey: 'test-key', theSportsDbKey: undefined })).toBe('api-football')
  })

  it('defaults to ESPN when neither a key nor a dataSource is set', () => {
    expect(selectDataSourceKind({ apiFootballKey: undefined, theSportsDbKey: undefined })).toBe('espn')
  })
})

describe('createDataSources', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('composes an ESPN-backed source by default and serves the catalog (MSW intercepts the proxy)', async () => {
    const sources = createDataSources({ apiFootballKey: undefined, theSportsDbKey: undefined })

    expect(sources.kind).toBe('espn')

    const teams = await sources.useCases.getTeamCatalog()
    expect(teams.map((team) => team.name)).toEqual(['Atlético Nacional', 'Millonarios'])
  })

  it('composes a mock-backed source when dataSource is explicitly mock', async () => {
    const sources = createDataSources({ apiFootballKey: undefined, theSportsDbKey: undefined, dataSource: 'mock' })

    expect(sources.kind).toBe('mock')

    const teams = await sources.useCases.getTeamCatalog()
    expect(teams.length).toBeGreaterThan(0)
    expect(teams.map((team) => team.name).slice(0, 2)).toEqual(['América de Cali', 'Atlético Nacional'])
  })

  it('composes an API-Football-backed source when a key is configured (MSW intercepts)', async () => {
    const sources = createDataSources({ apiFootballKey: 'test-key', theSportsDbKey: undefined })

    expect(sources.kind).toBe('api-football')

    const teams = await sources.useCases.getTeamCatalog()
    expect(teams.map((team) => team.name)).toEqual(['Atlético Nacional', 'Millonarios'])
  })
})