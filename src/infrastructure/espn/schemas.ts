/**
 * Zod boundary schemas for ESPN site-API responses (guía §11: validate at the
 * edge, fail fast with a typed error). Covers the two endpoints the ESPN
 * adapter uses — the team catalog and the scoreboard — so the wire format is
 * known only here and in the proxy function.
 */
import { z } from 'zod'
import { ValidationError } from '../../domain/errors'

const espnTeamSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  logos: z.array(z.object({ href: z.string() })).nullable(),
})

export type TeamEntryApi = z.infer<typeof espnTeamSchema>

export const teamsResponseSchema = z.object({
  sports: z.array(
    z.object({
      leagues: z.array(
        z.object({
          teams: z.array(z.object({ team: espnTeamSchema })),
        }),
      ),
    }),
  ),
})

const competitorSchema = z.object({
  homeAway: z.string(),
  team: z.object({ id: z.string(), displayName: z.string() }),
  score: z.string().nullable(),
})

const scoreboardEventSchema = z.object({
  id: z.string(),
  date: z.string(),
  status: z.object({ type: z.object({ name: z.string() }) }),
  competitions: z.array(z.object({ competitors: z.array(competitorSchema) })),
})

export const scoreboardResponseSchema = z.object({
  events: z.array(scoreboardEventSchema),
})

export type ScoreboardEventApi = z.infer<typeof scoreboardEventSchema>

const summaryCompetitionSchema = z.object({
  id: z.string(),
  date: z.string(),
  status: z.object({ type: z.object({ name: z.string() }) }),
  competitors: z.array(competitorSchema),
})

export const summaryResponseSchema = z.object({
  header: z.object({ competitions: z.array(summaryCompetitionSchema) }),
})

export type SummaryCompetitionApi = z.infer<typeof summaryCompetitionSchema>

/**
 * Team detail from the site API (GET /teams/{id}): the W-T-L record and the
 * human-readable standing summary. Extra fields are ignored so the shape stays
 * minimal.
 */
export const teamDetailSiteSchema = z.looseObject({
  team: z.object({
    record: z.object({
      items: z.array(z.object({ summary: z.string() })),
    }),
    standingSummary: z.string().nullable(),
  }),
})

export type TeamDetailSiteApi = z.infer<typeof teamDetailSiteSchema>

/** Team detail from the core API (GET /teams/{id}): venue name and city. */
export const teamDetailCoreSchema = z.looseObject({
  venue: z
    .object({
      fullName: z.string(),
      address: z.object({ city: z.string() }),
    })
    .nullable(),
})

export type TeamDetailCoreApi = z.infer<typeof teamDetailCoreSchema>

function parseResponse<S extends z.ZodType<unknown, unknown>>(source: string, raw: unknown, schema: S): z.output<S> {
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const detail = parsed.error.issues.map((issue) => issue.message).join('; ')
    throw new ValidationError(`${source} response rejected: ${detail}`)
  }
  return parsed.data
}

export function parseTeamsResponse(raw: unknown): TeamEntryApi[] {
  const parsed = parseResponse('espn teams', raw, teamsResponseSchema)
  return parsed.sports.flatMap((sport) => sport.leagues.flatMap((league) => league.teams.map((entry) => entry.team)))
}

export function parseScoreboardResponse(raw: unknown): ScoreboardEventApi[] {
  return parseResponse('espn scoreboard', raw, scoreboardResponseSchema).events
}

/** Returns the first competition under `header` — the single fixture requested by id. */
export function parseSummaryResponse(raw: unknown): SummaryCompetitionApi {
  const parsed = parseResponse('espn summary', raw, summaryResponseSchema)
  const competition = parsed.header.competitions[0]
  if (competition === undefined) {
    throw new ValidationError('espn summary response has no competitions')
  }
  return competition
}

export function parseTeamDetailSiteResponse(raw: unknown): TeamDetailSiteApi {
  return parseResponse('espn team detail (site)', raw, teamDetailSiteSchema)
}

export function parseTeamDetailCoreResponse(raw: unknown): TeamDetailCoreApi {
  return parseResponse('espn team detail (core)', raw, teamDetailCoreSchema)
}