/**
 * History application use case (spec prediction-history: persist a prediction
 * record, then reconcile each stored record against the real full-time result
 * of its own fixture, resolved individually by fixture id — no team-window
 * bound, so old or non-selected-team fixtures reconcile too). Repositories are
 * injected (guía §12): a history store and the fixtures port — the application
 * layer never imports infrastructure.
 *
 * Reconcile is best-effort per record: a transient failure resolving one
 * fixture (network, rate cap) leaves that record `pending` and never hides the
 * stored history — records are client data that must always render.
 */
import { reconcileOne } from '../domain/history/reconcile'
import type { Outcome1X2, PredictionRecord } from '../domain/football/model'
import type { HistoryRepository } from '../infrastructure/historyRepository'
import type { FixtureRepository } from './data/ports'

export type { HistoryRepository } from '../infrastructure/historyRepository'

export interface RecordPredictionInput {
  fixtureId: string
  home: string
  away: string
  kickoffUtc: string
  predictedOutcome: Outcome1X2
  /** Injectable clock so tests are deterministic (defaults to the real now). */
  now?: () => Date
}

export interface HistoryUseCases {
  readHistory(): PredictionRecord[]
  recordPrediction(input: RecordPredictionInput): PredictionRecord
  reconcileHistory(teamId: string | null): Promise<PredictionRecord[]>
}

export function createHistoryUseCases(repos: {
  history: HistoryRepository
  fixtures: FixtureRepository
}): HistoryUseCases {
  function recordPrediction(input: RecordPredictionInput): PredictionRecord {
    const createdAt = (input.now ?? (() => new Date()))().toISOString()
    const record: PredictionRecord = {
      fixtureId: input.fixtureId,
      home: input.home,
      away: input.away,
      kickoffUtc: input.kickoffUtc,
      predictedOutcome: input.predictedOutcome,
      model: 'poisson-elo-v1',
      createdAt,
      status: 'pending',
    }
    repos.history.upsert(record)
    return record
  }

  async function reconcileHistory(teamId: string | null): Promise<PredictionRecord[]> {
    void teamId
    const records = repos.history.readAll()
    const reconciled: PredictionRecord[] = []
    for (const record of records) {
      if (record.status !== 'pending') {
        reconciled.push(record)
        continue
      }
      try {
        const result = await repos.fixtures.getResultById(record.fixtureId)
        reconciled.push(
          result === null ? record : { ...record, status: reconcileOne(record, result.outcome) },
        )
      } catch {
        // Best-effort per record: a transient failure resolving this fixture
        // (network, rate cap) keeps the record pending instead of hiding the
        // whole stored history behind an error state.
        reconciled.push(record)
      }
    }
    const persisted = reconciled.map((record) => {
      repos.history.upsert(record)
      return record
    })
    return persisted
  }

  return {
    recordPrediction,
    reconcileHistory,
    readHistory: () => repos.history.readAll(),
  }
}