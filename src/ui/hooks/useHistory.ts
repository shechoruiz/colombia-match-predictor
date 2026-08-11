/**
 * History hook (design data flow + spec prediction-history: each record
 * reconciles against the real result of its own fixture by id, resolved
 * individually — null teamId reconciles the whole backlog too). Records are
 * client data, but we layer them behind TanStack Query so loading/error/retry
 * and the re-read-after-record invalidation come for free, matching the app
 * pattern. Pure composition: calls the injected history use cases, never
 * storage.
 */
import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { HistoryUseCases, RecordPredictionInput } from '../../application/historyUseCase'
import { countHistory } from '../../domain/history/reconcile'
import type { PredictionRecord } from '../../domain/football/model'

export interface HistoryState {
  records: PredictionRecord[]
  summary: ReturnType<typeof countHistory>
  isLoading: boolean
  isError: boolean
  refetch: () => void
  recordPrediction: (input: RecordPredictionInput) => void
}

/** Reconciles the history (selected team or whole backlog); `teamId` null → no team filter. */
export function useHistory(teamId: string | null, history: HistoryUseCases): HistoryState {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ['history', teamId],
    queryFn: async () => history.reconcileHistory(teamId),
    staleTime: 0,
  })

  const recordPrediction = useCallback(
    (input: RecordPredictionInput): void => {
      history.recordPrediction(input)
      void queryClient.invalidateQueries({ queryKey: ['history'] })
    },
    [history, queryClient],
  )

  const records = query.data ?? []
  return {
    records,
    summary: countHistory(records),
    isLoading: query.isPending,
    isError: query.isError,
    refetch: () => void query.refetch(),
    recordPrediction,
  }
}