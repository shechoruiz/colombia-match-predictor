/**
 * Unit tests for the history application use case (spec prediction-history:
 * persist a record when a prediction is made, then reconcile each stored
 * record against the real full-time result of its own fixture, resolved
 * individually by fixture id — no team-window bound). Repositories are
 * injected (guía §12); the MSW `/summary` route exercises the real ESPN path.
 */
import { describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import type { FixtureRepository, NextAndRecent } from './data/ports'
import type { MatchResult, PredictionRecord } from '../domain/football/model'
import { createHistoryRepository, type HistoryRepository } from '../infrastructure/historyRepository'
import { createEspnClient } from '../infrastructure/espn/client'
import { createEspnRepository } from '../infrastructure/espn/repositories'
import { ESPN_PROXY_URL } from '../test/handlers'
import { server } from '../test/server'
import { createHistoryUseCases } from './historyUseCase'

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map<string, string>()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

function record(fixtureId: string, predictedOutcome: PredictionRecord['predictedOutcome']): PredictionRecord {
  return {
    fixtureId,
    home: 'Millonarios',
    away: 'Atlético Nacional',
    kickoffUtc: '2026-08-01T20:00:00Z',
    predictedOutcome,
    model: 'poisson-elo-v1',
    createdAt: '2026-08-01T21:00:00Z',
    status: 'pending',
  }
}

function result(fixtureId: string, outcome: MatchResult['outcome']): MatchResult {
  return { fixtureId, kickoffUtc: '2026-08-01T20:00:00Z', homeGoals: 2, awayGoals: 1, outcome }
}

function stubFixtureRepo(
  feed: NextAndRecent,
  resultsById: Record<string, MatchResult> = {},
): FixtureRepository {
  return {
    getNextAndRecent: vi.fn(async () => feed),
    getResultById: vi.fn(async (fixtureId: string) => resultsById[fixtureId] ?? null),
  }
}

function makeRepo(storage: Pick<Storage, 'getItem' | 'setItem'>): HistoryRepository {
  return createHistoryRepository({ storage })
}

describe('createHistoryUseCases', () => {
  it('recordPrediction persists a pending record with the model and createdAt set', () => {
    const storage = memoryStorage()
    const useCases = createHistoryUseCases({
      history: makeRepo(storage),
      fixtures: stubFixtureRepo({ next: null, results: [] }),
    })

    const saved = useCases.recordPrediction({
      fixtureId: 'f1',
      home: 'Millonarios',
      away: 'Atlético Nacional',
      kickoffUtc: '2026-08-01T20:00:00Z',
      predictedOutcome: '1',
      now: () => new Date('2026-08-01T21:00:00Z'),
    })

    expect(saved.status).toBe('pending')
    expect(saved.model).toBe('poisson-elo-v1')
    expect(saved.createdAt).toBe('2026-08-01T21:00:00.000Z')
    expect(useCases.readHistory()).toHaveLength(1)
  })

  it('recordPrediction updates an existing record for the same fixture instead of duplicating', () => {
    const repo = makeHistoryRepoWithRecords([record('f1', 'X')])
    const useCases = createHistoryUseCases({
      history: repo,
      fixtures: stubFixtureRepo({ next: null, results: [] }),
    })

    useCases.recordPrediction({
      fixtureId: 'f1',
      home: 'Millonarios',
      away: 'Atlético Nacional',
      kickoffUtc: '2026-08-01T20:00:00Z',
      predictedOutcome: '2',
      now: () => new Date('2026-08-01T22:00:00Z'),
    })

    const records = useCases.readHistory()
    expect(records).toHaveLength(1)
    expect(records[0]?.predictedOutcome).toBe('2')
  })

  it('reconcileHistory resolves each pending record against its own fixture result', async () => {
    const repo = makeHistoryRepo()
    repo.upsert(record('f1', '1'))
    repo.upsert(record('f2', 'X'))
    const fixtures = stubFixtureRepo(
      { next: null, results: [] },
      { f1: result('f1', '1'), f2: result('f2', '1') },
    )
    const useCases = createHistoryUseCases({
      history: repo,
      fixtures,
    })

    const reconciled = await useCases.reconcileHistory('2893')
    expect(reconciled.map((r) => r.status)).toEqual(['hit', 'miss'])
    expect(fixtures.getResultById).toHaveBeenCalledWith('f1')
    expect(fixtures.getResultById).toHaveBeenCalledWith('f2')
  })

  it('keeps a record pending when its fixture result is unknown', async () => {
    const repo = makeHistoryRepo()
    repo.upsert(record('f1', '1'))
    const useCases = createHistoryUseCases({
      history: repo,
      fixtures: stubFixtureRepo({ next: null, results: [] }),
    })

    const reconciled = await useCases.reconcileHistory('2893')
    expect(reconciled.map((r) => r.status)).toEqual(['pending'])
  })

  it('keeps a pending record pending when its fixture result lookup fails', async () => {
    const repo = makeHistoryRepo()
    repo.upsert(record('f1', '1'))
    const fixtures: FixtureRepository = {
      getNextAndRecent: vi.fn(async () => ({ next: null, results: [] })),
      getResultById: vi.fn(async () => {
        throw new Error('rate limited')
      }),
    }
    const useCases = createHistoryUseCases({ history: repo, fixtures })

    const reconciled = await useCases.reconcileHistory('2893')
    expect(reconciled.map((r) => r.status)).toEqual(['pending'])
  })

  it('continues reconciling other records when one fixture lookup fails', async () => {
    const repo = makeHistoryRepo()
    repo.upsert(record('f1', '1'))
    repo.upsert(record('f2', 'X'))
    const fixtures: FixtureRepository = {
      getNextAndRecent: vi.fn(async () => ({ next: null, results: [] })),
      getResultById: vi.fn(async (fixtureId: string) => {
        if (fixtureId === 'f1') throw new Error('rate limited')
        return result('f2', '1')
      }),
    }
    const useCases = createHistoryUseCases({ history: repo, fixtures })

    const reconciled = await useCases.reconcileHistory('2893')
    expect(reconciled.map((r) => r.status)).toEqual(['pending', 'miss'])
  })

  it('leaves already-resolved records untouched while resolving pending ones', async () => {
    const repo = makeHistoryRepo()
    repo.upsert({ ...record('f1', '1'), status: 'hit' })
    repo.upsert(record('f2', 'X'))
    const fixtures = stubFixtureRepo({ next: null, results: [] }, { f2: result('f2', '1') })
    const useCases = createHistoryUseCases({ history: repo, fixtures })

    const reconciled = await useCases.reconcileHistory(null)
    expect(reconciled.map((r) => r.status)).toEqual(['hit', 'miss'])
    expect(fixtures.getResultById).toHaveBeenCalledTimes(1)
  })

  it('reconciles a pending record against the FINISHED result served by the MSW /summary route', async () => {
    const repo = makeHistoryRepo()
    repo.upsert(record('1001', '1'))
    const useCases = createHistoryUseCases({
      history: repo,
      fixtures: createEspnRepository(createEspnClient()),
    })

    const reconciled = await useCases.reconcileHistory(null)
    expect(reconciled).toHaveLength(1)
    expect(reconciled[0]?.status).toBe('hit')
  })

  it('keeps a record pending when the MSW /summary route reports a non-FINISHED status', async () => {
    server.use(
      http.get(ESPN_PROXY_URL, ({ request }) => {
        const apiPath = new URL(request.url).searchParams.get('path')
        if (apiPath === '/summary') {
          return HttpResponse.json({
            header: {
              competitions: [
                {
                  id: '9001',
                  date: '2026-08-02T20:00:00Z',
                  status: { type: { name: 'STATUS_SCHEDULED' } },
                  competitors: [
                    { homeAway: 'home', team: { id: '2893', displayName: 'A' }, score: null },
                    { homeAway: 'away', team: { id: '2900', displayName: 'B' }, score: null },
                  ],
                },
              ],
            },
          })
        }
        return new HttpResponse(null, { status: 404 })
      }),
    )
    const repo = makeHistoryRepo()
    repo.upsert(record('9001', '1'))
    const useCases = createHistoryUseCases({
      history: repo,
      fixtures: createEspnRepository(createEspnClient()),
    })

    const reconciled = await useCases.reconcileHistory(null)
    expect(reconciled.map((r) => r.status)).toEqual(['pending'])
  })

  it('keeps a record pending when the MSW /summary route 404s (unknown/expired fixture)', async () => {
    server.use(
      http.get(ESPN_PROXY_URL, ({ request }) => {
        const apiPath = new URL(request.url).searchParams.get('path')
        if (apiPath === '/summary') return new HttpResponse(null, { status: 404 })
        return new HttpResponse(null, { status: 404 })
      }),
    )
    const repo = makeHistoryRepo()
    repo.upsert(record('9999', '1'))
    const useCases = createHistoryUseCases({
      history: repo,
      fixtures: createEspnRepository(createEspnClient()),
    })

    const reconciled = await useCases.reconcileHistory(null)
    expect(reconciled.map((r) => r.status)).toEqual(['pending'])
  })
})

function makeHistoryRepo(): HistoryRepository {
  return createHistoryRepository({ storage: memoryStorage() })
}

function makeHistoryRepoWithRecords(records: PredictionRecord[]): HistoryRepository {
  const storage = new LocalBacking(records)
  return createHistoryRepository({ storage })
}

class LocalBacking implements Pick<Storage, 'getItem' | 'setItem'> {
  private value: string | null
  constructor(records: PredictionRecord[]) {
    this.value = JSON.stringify(records)
  }
  getItem(): string | null {
    return this.value
  }
  setItem(_key: string, value: string): void {
    this.value = value
  }
}
