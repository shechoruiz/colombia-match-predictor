import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../domain/errors'
import {
  parseScoreboardResponse,
  parseSummaryResponse,
  parseTeamDetailCoreResponse,
  parseTeamDetailSiteResponse,
  parseTeamsResponse,
} from './schemas'

describe('parseTeamsResponse', () => {
  it('accepts a well-formed teams payload and returns the catalog', () => {
    const teams = parseTeamsResponse({
      sports: [
        {
          leagues: [
            {
              teams: [
                { team: { id: '2893', displayName: 'Atlético Nacional', logos: [{ href: 'https://x/an.png' }] } },
              ],
            },
          ],
        },
      ],
    })
    expect(teams).toHaveLength(1)
    expect(teams[0]?.displayName).toBe('Atlético Nacional')
    expect(teams[0]?.logos?.[0]?.href).toBe('https://x/an.png')
  })

  it('accepts a team with a null logos array', () => {
    const teams = parseTeamsResponse({
      sports: [{ leagues: [{ teams: [{ team: { id: '1', displayName: 'Once Caldas', logos: null } }] }] }],
    })
    expect(teams[0]?.logos).toBeNull()
  })

  it('rejects a payload without the sports key', () => {
    expect(() => parseTeamsResponse({ leagues: [] })).toThrow(ValidationError)
  })

  it('rejects a team entry missing its displayName', () => {
    expect(() =>
      parseTeamsResponse({ sports: [{ leagues: [{ teams: [{ team: { id: '1', logos: [] } }] }] }] }),
    ).toThrow(ValidationError)
  })
})

describe('parseScoreboardResponse', () => {
  const validEvent = {
    id: '1001',
    date: '2026-08-10T20:00:00Z',
    status: { type: { name: 'STATUS_FULL_TIME' } },
    competitions: [
      {
        competitors: [
          { homeAway: 'home', team: { id: '2893', displayName: 'A' }, score: '2' },
          { homeAway: 'away', team: { id: '2900', displayName: 'B' }, score: '1' },
        ],
      },
    ],
  }

  it('accepts a well-formed scoreboard payload', () => {
    const events = parseScoreboardResponse({ events: [validEvent] })
    expect(events).toHaveLength(1)
    expect(events[0]?.id).toBe('1001')
    expect(events[0]?.competitions[0]?.competitors[0]?.score).toBe('2')
  })

  it('accepts an event whose score is null (not started)', () => {
    const events = parseScoreboardResponse({
      events: [
        {
          ...validEvent,
          id: '1002',
          competitions: [
            {
              competitors: [
                { homeAway: 'home', team: { id: '2893', displayName: 'A' }, score: null },
                { homeAway: 'away', team: { id: '2900', displayName: 'B' }, score: null },
              ],
            },
          ],
        },
      ],
    })
    expect(events[0]?.competitions[0]?.competitors[0]?.score).toBeNull()
  })

  it('rejects a payload with no events key', () => {
    expect(() => parseScoreboardResponse({ data: [] })).toThrow(ValidationError)
  })

  it('rejects an event whose date is missing', () => {
    const invalid = { id: '1001', status: validEvent.status, competitions: validEvent.competitions }
    expect(() => parseScoreboardResponse({ events: [invalid] })).toThrow(ValidationError)
  })
})

describe('parseSummaryResponse', () => {
  const validSummary = {
    header: {
      competitions: [
        {
          id: '1001',
          date: '2026-08-10T20:00:00Z',
          status: { type: { name: 'STATUS_FULL_TIME' } },
          competitors: [
            { homeAway: 'home', team: { id: '2893', displayName: 'A' }, score: '2' },
            { homeAway: 'away', team: { id: '2900', displayName: 'B' }, score: '1' },
          ],
        },
      ],
    },
  }

  it('returns the first competition under header', () => {
    const competition = parseSummaryResponse(validSummary)
    expect(competition.id).toBe('1001')
    expect(competition.status.type.name).toBe('STATUS_FULL_TIME')
    expect(competition.competitors[0]?.score).toBe('2')
  })

  it('accepts a competition whose score is null (not started)', () => {
    const competition = parseSummaryResponse({
      header: {
        competitions: [
          {
            ...validSummary.header.competitions[0],
            status: { type: { name: 'STATUS_SCHEDULED' } },
            competitors: [
              { homeAway: 'home', team: { id: '2893', displayName: 'A' }, score: null },
              { homeAway: 'away', team: { id: '2900', displayName: 'B' }, score: null },
            ],
          },
        ],
      },
    })
    expect(competition.competitors[0]?.score).toBeNull()
  })

  it('rejects a payload without the header key', () => {
    expect(() => parseSummaryResponse({ competitions: [] })).toThrow(ValidationError)
  })

  it('rejects a payload with an empty competitions list under header', () => {
    expect(() => parseSummaryResponse({ header: { competitions: [] } })).toThrow(ValidationError)
  })
})

describe('parseTeamDetailSiteResponse', () => {
  it('accepts a well-formed site detail payload with a record and standing', () => {
    const detail = parseTeamDetailSiteResponse({
      team: {
        record: { items: [{ description: 'Overall Record', summary: '0-1-2' }] },
        standingSummary: '15th in Colombian Primera A',
      },
    })
    expect(detail.team.record.items[0]?.summary).toBe('0-1-2')
    expect(detail.team.standingSummary).toBe('15th in Colombian Primera A')
  })

  it('accepts an empty record items list and a null standingSummary', () => {
    const detail = parseTeamDetailSiteResponse({
      team: { record: { items: [] }, standingSummary: null },
    })
    expect(detail.team.record.items).toEqual([])
    expect(detail.team.standingSummary).toBeNull()
  })

  it('rejects a payload without the team key', () => {
    expect(() => parseTeamDetailSiteResponse({ record: { items: [] } })).toThrow(ValidationError)
  })

  it('rejects a record item without a summary', () => {
    expect(() =>
      parseTeamDetailSiteResponse({
        team: { record: { items: [{ description: 'Overall Record' }] }, standingSummary: null },
      }),
    ).toThrow(ValidationError)
  })
})

describe('parseTeamDetailCoreResponse', () => {
  it('accepts a payload with a venue and city', () => {
    const detail = parseTeamDetailCoreResponse({
      venue: {
        fullName: 'Armando Maestre Pavajeau',
        address: { city: 'Valledupar', country: 'Colombia' },
      },
    })
    expect(detail.venue?.fullName).toBe('Armando Maestre Pavajeau')
    expect(detail.venue?.address.city).toBe('Valledupar')
  })

  it('accepts a null venue (team without a mapped venue)', () => {
    const detail = parseTeamDetailCoreResponse({ venue: null })
    expect(detail.venue).toBeNull()
  })

  it('rejects a payload without the venue key', () => {
    expect(() => parseTeamDetailCoreResponse({ address: { city: 'Valledupar' } })).toThrow(ValidationError)
  })

  it('rejects a venue without a city in its address', () => {
    expect(() =>
      parseTeamDetailCoreResponse({ venue: { fullName: 'Armando Maestre Pavajeau', address: {} } }),
    ).toThrow(ValidationError)
  })
})