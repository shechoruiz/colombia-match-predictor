import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { ApiError, ValidationError } from '../../domain/errors'
import { ESPN_PROXY_URL, espnScoreboardPayload } from '../../test/handlers'
import { server } from '../../test/server'
import { createEspnClient } from './client'
import { createEspnRepository } from './repositories'

const repo = createEspnRepository(createEspnClient())

interface CompetitorInput {
  id: string
  displayName: string
  homeAway: 'home' | 'away'
  score: string | null
}

function competitor({ id, displayName, homeAway, score }: CompetitorInput): unknown {
  return { homeAway, team: { id, displayName }, score }
}

function buildEvent(id: string, date: string, statusName: string, competitors: unknown[]): unknown {
  return { id, date, status: { type: { name: statusName } }, competitions: [{ competitors }] }
}

function summaryPayload(competition: {
  id: string
  date: string
  status: { type: { name: string } }
  competitors: unknown[]
}) {
  return { header: { competitions: [competition] } }
}

function summaryCompetition(
  id: string,
  statusName: string,
  competitors: unknown[],
  date = '2000-01-01T20:00:00Z',
) {
  return { id, date, status: { type: { name: statusName } }, competitors }
}

function scoreboard(events: unknown[]): { events: unknown[] } {
  return { events }
}

describe('createEspnRepository (MSW integration)', () => {
  it('maps the teams payload into domain teams sorted by name', async () => {
    const teams = await repo.getTeams()
    expect(teams).toEqual([
      { id: '2893', name: 'Atlético Nacional', crestUrl: 'https://c.com/an.png' },
      { id: '2900', name: 'Millonarios', crestUrl: 'https://c.com/mil.png' },
    ])
  })

  it('splits the scoreboard payload into next fixture and FINISHED results for the team', async () => {
    const { next, results } = await repo.getNextAndRecent('2893')
    expect(next).toEqual({
      id: '1002',
      home: 'Millonarios',
      away: 'Atlético Nacional',
      kickoffUtc: '2099-01-01T20:00:00Z',
      status: 'SCHEDULED',
    })
    expect(results).toEqual([
      { fixtureId: '1001', kickoffUtc: '2000-01-01T20:00:00Z', homeGoals: 2, awayGoals: 1, outcome: '1' },
    ])
  })

  it('requests the scoreboard with a YYYYMMDD-YYYYMMDD dates range', async () => {
    let seenDates = ''
    server.use(
      http.get(ESPN_PROXY_URL, ({ request }) => {
        seenDates = new URL(request.url).searchParams.get('dates') ?? ''
        return HttpResponse.json({ events: [] })
      }),
    )
    await repo.getNextAndRecent('2893')
    expect(seenDates).toMatch(/^\d{8}-\d{8}$/)
  })

  it('ignores events of other teams without breaking', async () => {
    server.use(
      http.get(
        ESPN_PROXY_URL,
        () =>
          HttpResponse.json(
            scoreboard([
              buildEvent('o1', '2000-01-01T20:00:00Z', 'STATUS_FULL_TIME', [
                competitor({ id: '999', displayName: 'Otro', homeAway: 'home', score: '1' }),
                competitor({ id: '888', displayName: 'Rival', homeAway: 'away', score: '1' }),
              ]),
              buildEvent('o2', '2099-01-01T20:00:00Z', 'STATUS_SCHEDULED', [
                competitor({ id: '999', displayName: 'Otro', homeAway: 'home', score: null }),
                competitor({ id: '888', displayName: 'Rival', homeAway: 'away', score: null }),
              ]),
            ]),
          ),
      ),
    )
    const { next, results } = await repo.getNextAndRecent('2893')
    expect(next).toBeNull()
    expect(results).toEqual([])
  })

  it('filters out unknown statuses (CANCELED/POSTPONED) without breaking', async () => {
    server.use(
      http.get(
        ESPN_PROXY_URL,
        () =>
          HttpResponse.json(
            scoreboard([
              buildEvent('c1', '2000-01-01T20:00:00Z', 'STATUS_CANCELED', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: null }),
                competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'away', score: null }),
              ]),
              buildEvent('n1', '2099-01-01T20:00:00Z', 'STATUS_SCHEDULED', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'away', score: null }),
                competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'home', score: null }),
              ]),
            ]),
          ),
      ),
    )
    const { next, results } = await repo.getNextAndRecent('2893')
    expect(next?.id).toBe('n1')
    expect(results).toEqual([])
  })

  it('skips FINISHED events whose score is missing', async () => {
    server.use(
      http.get(
        ESPN_PROXY_URL,
        () =>
          HttpResponse.json(
            scoreboard([
              buildEvent('ns1', '2000-01-01T20:00:00Z', 'STATUS_FULL_TIME', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: null }),
                competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'away', score: null }),
              ]),
              buildEvent('n1', '2099-01-01T20:00:00Z', 'STATUS_SCHEDULED', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: null }),
                competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'away', score: null }),
              ]),
            ]),
          ),
      ),
    )
    const { next, results } = await repo.getNextAndRecent('2893')
    expect(next?.id).toBe('n1')
    expect(results).toEqual([])
  })

  it('returns a null next when no match remains scheduled', async () => {
    server.use(
      http.get(
        ESPN_PROXY_URL,
        () =>
          HttpResponse.json(
            scoreboard([
              buildEvent('r1', '2000-01-01T20:00:00Z', 'STATUS_FULL_TIME', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: '2' }),
                competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'away', score: '1' }),
              ]),
            ]),
          ),
      ),
    )
    const { next, results } = await repo.getNextAndRecent('2893')
    expect(next).toBeNull()
    expect(results).toHaveLength(1)
  })

  it('returns only the last 5 results sorted newest first', async () => {
    const events = Array.from({ length: 6 }, (_, index) =>
      buildEvent(`r${index}`, `2000-01-0${index + 1}T20:00:00Z`, 'STATUS_FULL_TIME', [
        competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: `${6 - index}` }),
        competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'away', score: '0' }),
      ]),
    )
    server.use(http.get(ESPN_PROXY_URL, () => HttpResponse.json(scoreboard(events))))
    const { results } = await repo.getNextAndRecent('2893')
    expect(results.map((result) => result.fixtureId)).toEqual(['r5', 'r4', 'r3', 'r2', 'r1'])
    expect(results[0]?.homeGoals).toBe(1)
  })

  it('surfaces a typed ValidationError on a malformed scoreboard payload', async () => {
    server.use(http.get(ESPN_PROXY_URL, () => HttpResponse.json({ events: [{ id: 'x' }] })))
    await expect(repo.getNextAndRecent('1')).rejects.toThrow(ValidationError)
  })

  it('surfaces a typed ApiError when the proxy returns HTTP 500', async () => {
    server.use(http.get(ESPN_PROXY_URL, () => HttpResponse.json({}, { status: 500 })))
    await expect(repo.getTeams()).rejects.toThrow(ApiError)
  })
})

describe('espnScoreboardPayload fixture sanity', () => {
  it('default handler serves the mixed payload for the scoreboard path', async () => {
    const { next, results } = await repo.getNextAndRecent('2900')
    expect(next?.id).toBe(espnScoreboardPayload.events[1]?.id)
    expect(results).toHaveLength(1)
  })
})

describe('createEspnRepository.getResultById', () => {
  it('resolves a FINISHED fixture summary into its MatchResult', async () => {
    const result = await repo.getResultById('1001')
    expect(result).toEqual({
      fixtureId: '1001',
      kickoffUtc: '2000-01-01T20:00:00Z',
      homeGoals: 2,
      awayGoals: 1,
      outcome: '1',
    })
  })

  it('returns null when the summary status is not FINISHED', async () => {
    server.use(
      http.get(
        ESPN_PROXY_URL,
        () =>
          HttpResponse.json(
            summaryPayload(
              summaryCompetition('s1', 'STATUS_SCHEDULED', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: null }),
                competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'away', score: null }),
              ]),
            ),
          ),
      ),
    )
    await expect(repo.getResultById('s1')).resolves.toBeNull()
  })

  it('returns null when the summary has no home/away orientation', async () => {
    server.use(
      http.get(
        ESPN_PROXY_URL,
        () =>
          HttpResponse.json(
            summaryPayload(
              summaryCompetition('s2', 'STATUS_FULL_TIME', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: '2' }),
              ]),
            ),
          ),
      ),
    )
    await expect(repo.getResultById('s2')).resolves.toBeNull()
  })

  it('returns null when a score is missing', async () => {
    server.use(
      http.get(
        ESPN_PROXY_URL,
        () =>
          HttpResponse.json(
            summaryPayload(
              summaryCompetition('s3', 'STATUS_FULL_TIME', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: null }),
                competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'away', score: '1' }),
              ]),
            ),
          ),
      ),
    )
    await expect(repo.getResultById('s3')).resolves.toBeNull()
  })

  it('returns null when a score does not parse as a number', async () => {
    server.use(
      http.get(
        ESPN_PROXY_URL,
        () =>
          HttpResponse.json(
            summaryPayload(
              summaryCompetition('s4', 'STATUS_FULL_TIME', [
                competitor({ id: '2893', displayName: 'Nacional', homeAway: 'home', score: 'xyz' }),
                competitor({ id: '2900', displayName: 'Millonarios', homeAway: 'away', score: '1' }),
              ]),
            ),
          ),
      ),
    )
    await expect(repo.getResultById('s4')).resolves.toBeNull()
  })

  it('returns null when the proxy 404s an unknown fixture id', async () => {
    server.use(http.get(ESPN_PROXY_URL, () => new HttpResponse(null, { status: 404 })))
    await expect(repo.getResultById('9999')).resolves.toBeNull()
  })

  it('surfaces a typed ValidationError on a malformed summary payload', async () => {
    server.use(http.get(ESPN_PROXY_URL, () => HttpResponse.json({ header: {} })))
    await expect(repo.getResultById('1')).rejects.toThrow(ValidationError)
  })
})

describe('createEspnRepository.getTeamDetail', () => {
  /** Handler that serves the site host (record) or the core host (venue). */
  function detailHandler(venue: unknown, standingSummary: string | null, recordSummary: string) {
    return http.get(ESPN_PROXY_URL, ({ request }) => {
      const url = new URL(request.url)
      if (url.searchParams.get('host') === 'core') {
        return HttpResponse.json({ venue })
      }
      return HttpResponse.json({
        team: {
          record: { items: [{ description: 'Overall Record', summary: recordSummary }] },
          standingSummary,
        },
      })
    })
  }

  it('maps the site + core payloads into a TeamDetail', async () => {
    server.use(
      detailHandler(
        { fullName: 'Armando Maestre Pavajeau', address: { city: 'Valledupar', country: 'Colombia' } },
        '15th in Colombian Primera A',
        '0-1-2',
      ),
    )

    const detail = await repo.getTeamDetail('9761')

    expect(detail).toEqual({
      teamId: '9761',
      city: 'Valledupar',
      stadium: 'Armando Maestre Pavajeau',
      recordSummary: '0-1-2',
      standingPosition: 15,
    })
  })

  it('keeps city and stadium null when the core venue is null', async () => {
    server.use(detailHandler(null, '3rd in Colombian Primera A', '2-0-0'))

    const detail = await repo.getTeamDetail('2893')

    expect(detail).toEqual({
      teamId: '2893',
      city: null,
      stadium: null,
      recordSummary: '2-0-0',
      standingPosition: 3,
    })
  })

  it('reports a null standing position when the standing summary has no number', async () => {
    server.use(
      detailHandler(
        { fullName: 'Metropolitano', address: { city: 'Barranquilla' } },
        'Unranked',
        '1-0-0',
      ),
    )

    const detail = await repo.getTeamDetail('2900')

    expect(detail?.standingPosition).toBeNull()
    expect(detail?.recordSummary).toBe('1-0-0')
  })

  it('reports a null record when the site has no record items', async () => {
    server.use(
      http.get(ESPN_PROXY_URL, ({ request }) => {
        const url = new URL(request.url)
        if (url.searchParams.get('host') === 'core') {
          return HttpResponse.json({ venue: null })
        }
        return HttpResponse.json({ team: { record: { items: [] }, standingSummary: null } })
      }),
    )

    const detail = await repo.getTeamDetail('2900')

    expect(detail).toEqual({
      teamId: '2900',
      city: null,
      stadium: null,
      recordSummary: null,
      standingPosition: null,
    })
  })

  it('surfaces a typed ApiError when the site host 404s an unknown team id', async () => {
    server.use(
      http.get(ESPN_PROXY_URL, ({ request }) => {
        const url = new URL(request.url)
        if (url.searchParams.get('host') !== 'core') return new HttpResponse(null, { status: 404 })
        return HttpResponse.json({ venue: null })
      }),
    )
    await expect(repo.getTeamDetail('9999')).rejects.toThrow(ApiError)
  })
})