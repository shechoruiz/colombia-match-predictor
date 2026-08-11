/**
 * Cache-first decorator around a football repository (design D5). TTL windows:
 * teams 24h, fixtures+results+team-detail 15min. The daily budget guard is
 * OPTIONAL: the api-football source passes a budget so it fails fast before
 * burning its upstream cap; the key-less ESPN source omits it (free, uncapped).
 */
import { withCacheFirst } from '../cache/cacheFirst'
import { withBudgetGuard, type DailyBudget } from '../cache/dailyBudget'
import type { TtlCache } from '../cache/ttlCache'
import type { FootballDataRepository } from './repositories'

const TEAMS_TTL_MS = 24 * 60 * 60 * 1000
const FIXTURES_TTL_MS = 15 * 60 * 1000

export function createCachedFootballRepository(
  source: FootballDataRepository,
  cache: TtlCache,
  budget?: DailyBudget,
): FootballDataRepository {
  return {
    getTeams() {
      return withCacheFirst({
        cache,
        key: 'teams',
        ttlMs: TEAMS_TTL_MS,
        fetch: budget === undefined ? () => source.getTeams() : withBudgetGuard(budget, () => source.getTeams()),
      })()
    },
    getNextAndRecent(teamId) {
      return withCacheFirst({
        cache,
        key: `fixtures:${teamId}`,
        ttlMs: FIXTURES_TTL_MS,
        fetch:
          budget === undefined
            ? () => source.getNextAndRecent(teamId)
            : withBudgetGuard(budget, () => source.getNextAndRecent(teamId)),
      })()
    },
    getResultById(fixtureId) {
      return withCacheFirst({
        cache,
        key: `result:${fixtureId}`,
        ttlMs: FIXTURES_TTL_MS,
        fetch:
          budget === undefined
            ? () => source.getResultById(fixtureId)
            : withBudgetGuard(budget, () => source.getResultById(fixtureId)),
      })()
    },
    getTeamDetail(teamId) {
      return withCacheFirst({
        cache,
        key: `teamDetail:${teamId}`,
        ttlMs: FIXTURES_TTL_MS,
        fetch:
          budget === undefined
            ? () => source.getTeamDetail(teamId)
            : withBudgetGuard(budget, () => source.getTeamDetail(teamId)),
      })()
    },
  }
}