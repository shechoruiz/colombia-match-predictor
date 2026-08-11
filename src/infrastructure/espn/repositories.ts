/**
 * ESPN adapter: maps the Zod-validated teams/scoreboard payloads into domain
 * types (Team, Fixture, MatchResult). The 2026 season is served for free, so
 * a single scoreboard call over a [-30d, +60d] window feeds both the next
 * fixture and the recent results — no pagination, no request budget. Unknown
 * statuses (e.g. CANCELED/POSTPONED) and FINISHED events without a score are
 * filtered out rather than thrown, so one odd match never breaks the feed.
 */
import { ApiError } from '../../domain/errors'
import type { FixtureRepository, NextAndRecent, TeamRepository } from '../../application/data/ports'
import type { Fixture, FixtureStatus, MatchResult, Team } from '../../domain/football/model'
import { outcomeFromGoals } from '../api-football/repositories'
import type { EspnClient } from './client'
import {
  parseScoreboardResponse,
  parseSummaryResponse,
  parseTeamDetailCoreResponse,
  parseTeamDetailSiteResponse,
  parseTeamsResponse,
  type ScoreboardEventApi,
  type SummaryCompetitionApi,
  type TeamEntryApi,
} from './schemas'

const NEXT_WINDOW_PAST_DAYS = 30
const NEXT_WINDOW_FUTURE_DAYS = 60
const MAX_RESULTS = 5

/** ESPN status names → domain FixtureStatus. Unknown names are filtered out. */
const STATUS_MAP: Readonly<Record<string, FixtureStatus>> = {
  STATUS_SCHEDULED: 'SCHEDULED',
  STATUS_PRE_GAME: 'SCHEDULED',
  STATUS_TIMED: 'SCHEDULED',
  STATUS_IN_PROGRESS: 'IN_PLAY',
  STATUS_FULL_TIME: 'FINISHED',
}

function mapStatus(name: string): FixtureStatus | undefined {
  return STATUS_MAP[name]
}

export function createEspnRepository(client: EspnClient): TeamRepository & FixtureRepository {
  return {
    async getTeams() {
      const raw = await client.get('/teams')
      return parseTeamsResponse(raw).map(toDomainTeam).sort((a, b) => a.name.localeCompare(b.name))
    },
    async getNextAndRecent(teamId) {
      const raw = await client.get('/scoreboard', { dates: scoreboardDates() })
      return splitEvents(parseScoreboardResponse(raw), teamId)
    },
    async getResultById(fixtureId) {
      let raw: unknown
      try {
        raw = await client.get('/summary', { event: fixtureId })
      } catch (error) {
        // An unknown/expired fixture id (HTTP 404 from the proxy) means "no
        // resolvable result yet": the record stays pending rather than failing
        // the whole reconciliation because one old fixture no longer exists.
        if (error instanceof ApiError) return null
        throw error
      }
      const competition = parseSummaryResponse(raw)
      if (competition.status.type.name !== 'STATUS_FULL_TIME') return null
      return summaryToDomainResult(fixtureId, competition)
    },
    async getTeamDetail(teamId) {
      // The site host is the primary source (record + standing) and the core
      // host the venue. Both resolve in parallel; the site schema tolerates a
      // null standingSummary and the core schema a null venue (teams without a
      // mapped venue), so only a genuinely malformed payload — or an upstream
      // HTTP failure, surfaced as ApiError — rejects here.
      const [siteRaw, coreRaw] = await Promise.all([
        client.get(`/teams/${teamId}`),
        client.get(`/teams/${teamId}`, {}, 'core'),
      ])
      const site = parseTeamDetailSiteResponse(siteRaw)
      const core = parseTeamDetailCoreResponse(coreRaw)
      return {
        teamId,
        city: core.venue?.address.city ?? null,
        stadium: core.venue?.fullName ?? null,
        recordSummary: site.team.record.items[0]?.summary ?? null,
        standingPosition: standingPositionFromSummary(site.team.standingSummary),
      }
    },
  }
}

function standingPositionFromSummary(standingSummary: string | null): number | null {
  if (standingSummary === null) return null
  const position = Number.parseInt(standingSummary, 10)
  return Number.isNaN(position) ? null : position
}

export function toDomainTeam(entry: TeamEntryApi): Team {
  return {
    id: entry.id,
    name: entry.displayName,
    crestUrl: entry.logos?.[0]?.href ?? null,
  }
}

function toDomainFixture(event: ScoreboardEventApi, status: FixtureStatus): Fixture {
  const competitors = event.competitions[0]?.competitors ?? []
  const home = competitors.find((competitor) => competitor.homeAway === 'home')
  const away = competitors.find((competitor) => competitor.homeAway === 'away')
  return {
    id: event.id,
    home: home?.team.displayName ?? 'TBD',
    away: away?.team.displayName ?? 'TBD',
    kickoffUtc: event.date,
    status,
  }
}

/** FINISHED events without a home/away orientation or a score are skipped. */
function toDomainResult(event: ScoreboardEventApi): MatchResult | null {
  const competitors = event.competitions[0]?.competitors ?? []
  const home = competitors.find((competitor) => competitor.homeAway === 'home')
  const away = competitors.find((competitor) => competitor.homeAway === 'away')
  if (home === undefined || away === undefined) return null
  if (home.score === null || away.score === null) return null

  const homeGoals = Number.parseInt(home.score, 10)
  const awayGoals = Number.parseInt(away.score, 10)
  if (Number.isNaN(homeGoals) || Number.isNaN(awayGoals)) return null

  return {
    fixtureId: event.id,
    kickoffUtc: event.date,
    homeGoals,
    awayGoals,
    outcome: outcomeFromGoals(homeGoals, awayGoals),
  }
}

/** FINISHED summary events without a home/away orientation or a score → null. */
function summaryToDomainResult(
  fixtureId: string,
  competition: SummaryCompetitionApi,
): MatchResult | null {
  const home = competition.competitors.find((competitor) => competitor.homeAway === 'home')
  const away = competition.competitors.find((competitor) => competitor.homeAway === 'away')
  if (home === undefined || away === undefined) return null
  if (home.score === null || away.score === null) return null

  const homeGoals = Number.parseInt(home.score, 10)
  const awayGoals = Number.parseInt(away.score, 10)
  if (Number.isNaN(homeGoals) || Number.isNaN(awayGoals)) return null

  return {
    fixtureId,
    kickoffUtc: competition.date,
    homeGoals,
    awayGoals,
    outcome: outcomeFromGoals(homeGoals, awayGoals),
  }
}

function splitEvents(events: ScoreboardEventApi[], teamId: string): NextAndRecent {
  const nowMs = Date.now()
  const involved = events.filter((event) => involvesTeam(event, teamId))
  const relevant = involved.flatMap((event) => {
    const status = mapStatus(event.status.type.name)
    if (status === undefined) return []
    return [{ event, status, kickoffMs: new Date(event.date).getTime() }]
  })

  const nextEntry = relevant
    .filter((entry) => entry.status !== 'FINISHED' && entry.kickoffMs >= nowMs)
    .sort((a, b) => a.kickoffMs - b.kickoffMs)[0]

  return {
    next: nextEntry === undefined ? null : toDomainFixture(nextEntry.event, nextEntry.status),
    results: relevant
      .filter((entry) => entry.status === 'FINISHED')
      .map((entry) => toDomainResult(entry.event))
      .filter((result): result is MatchResult => result !== null)
      .sort((a, b) => b.kickoffUtc.localeCompare(a.kickoffUtc))
      .slice(0, MAX_RESULTS),
  }
}

function involvesTeam(event: ScoreboardEventApi, teamId: string): boolean {
  const competitors = event.competitions[0]?.competitors ?? []
  return competitors.some((competitor) => competitor.team.id === teamId)
}

function scoreboardDates(): string {
  const now = Date.now()
  const start = new Date(now - NEXT_WINDOW_PAST_DAYS * 24 * 60 * 60 * 1000)
  const end = new Date(now + NEXT_WINDOW_FUTURE_DAYS * 24 * 60 * 60 * 1000)
  return `${formatDate(start)}-${formatDate(end)}`
}

function formatDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}${month}${day}`
}