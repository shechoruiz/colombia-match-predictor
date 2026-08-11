/**
 * Server-state hook for the selected team's detail block (crest + venue +
 * record). The fetch is gated on a non-null teamId, and the detail is
 * complementary to the main view: an error only hides the block, never the
 * prediction panel. The TTL mirrors the 15min window of other fast-changing
 * data (the record shifts after every match).
 */
import { useQuery } from '@tanstack/react-query'
import type { FootballUseCases } from '../../application/useCases'
import type { TeamDetail } from '../../domain/football/model'

export const TEAM_DETAIL_STALE_TIME_MS = 15 * 60 * 1000

export interface TeamDetailState {
  detail: TeamDetail | null
  isLoading: boolean
  isError: boolean
}

export function useTeamDetail(teamId: string | null, useCases: FootballUseCases): TeamDetailState {
  const query = useQuery({
    queryKey: ['teamDetail', teamId],
    queryFn: () => useCases.getTeamDetail(teamId as string),
    enabled: teamId !== null,
    staleTime: TEAM_DETAIL_STALE_TIME_MS,
  })

  return {
    detail: query.data ?? null,
    isLoading: query.isPending,
    isError: query.isError,
  }
}
