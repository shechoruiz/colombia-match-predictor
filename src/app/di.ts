/**
 * Composition root: selects the data source once at startup (design D6 + spec
 * "Mock/dev source switchable"). Selection order: explicit config → key
 * configured → ESPN (the free, key-less 2026 season default). API-Football is
 * cache-first + daily budget guard; ESPN is cache-first without a budget
 * (no cap). There is NO runtime fallback to the mock source — an ESPN or
 * API-Football failure surfaces as an error state, never silent data. The UI
 * layer depends only on the application use cases, so swapping sources never
 * touches it.
 */
import { createFootballUseCases, type FootballUseCases } from '../application/useCases'
import { createHistoryUseCases, type HistoryUseCases } from '../application/historyUseCase'
import { createApiFootballClient } from '../infrastructure/api-football/client'
import { createCachedFootballRepository } from '../infrastructure/api-football/cachedRepository'
import { createApiFootballRepository } from '../infrastructure/api-football/repositories'
import { createDailyBudget, type DailyBudget } from '../infrastructure/cache/dailyBudget'
import { createPersistentTtlCache } from '../infrastructure/cache/persistentTtlCache'
import { loadApiConfig, type ApiConfig, type DataSourceKind } from '../infrastructure/config'
import { createEspnClient } from '../infrastructure/espn/client'
import { createEspnRepository } from '../infrastructure/espn/repositories'
import { createHistoryRepository } from '../infrastructure/historyRepository'
import { createMockSource } from '../infrastructure/mock/source'

export type { DataSourceKind }

/** Pure decision factor kept separate so the source-selection rule is unit-testable. */
export function selectDataSourceKind(config: ApiConfig): DataSourceKind {
  if (config.dataSource !== undefined) return config.dataSource
  if (config.apiFootballKey !== undefined) return 'api-football'
  return 'espn'
}

export interface AppDataSources {
  kind: DataSourceKind
  useCases: FootballUseCases
  history: HistoryUseCases
}

export function createDataSources(config: ApiConfig = loadApiConfig()): AppDataSources {
  switch (selectDataSourceKind(config)) {
    case 'api-football':
      return createApiFootballSources(config)
    case 'espn':
      return createEspnSources()
    case 'mock':
      return createMockSources()
  }
}

function createApiFootballSources(config: ApiConfig): AppDataSources {
  const client = createApiFootballClient(config)
  const source = createApiFootballRepository(client)
  const cached = createCachedFootballRepository(source, createPersistentTtlCache(localStorage), defaultDailyBudget())
  return {
    kind: 'api-football',
    useCases: createFootballUseCases({ teams: cached, fixtures: cached }),
    history: createHistoryUseCases({ history: defaultHistoryRepository(), fixtures: cached }),
  }
}

function createEspnSources(): AppDataSources {
  const client = createEspnClient()
  const source = createEspnRepository(client)
  const cached = createCachedFootballRepository(source, createPersistentTtlCache(localStorage))
  return {
    kind: 'espn',
    useCases: createFootballUseCases({ teams: cached, fixtures: cached }),
    history: createHistoryUseCases({ history: defaultHistoryRepository(), fixtures: cached }),
  }
}

function createMockSources(): AppDataSources {
  const mock = createMockSource()
  return {
    kind: 'mock',
    useCases: createFootballUseCases({ teams: mock.teams, fixtures: mock.fixtures }),
    history: createHistoryUseCases({
      history: defaultHistoryRepository(),
      fixtures: mock.fixtures,
    }),
  }
}

function defaultDailyBudget(): DailyBudget {
  return createDailyBudget({ storage: localStorage })
}

function defaultHistoryRepository() {
  return createHistoryRepository({ storage: localStorage })
}