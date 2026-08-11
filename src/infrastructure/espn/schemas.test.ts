import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../domain/errors'
import { parseScoreboardResponse, parseSummaryResponse, parseTeamsResponse } from './schemas'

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