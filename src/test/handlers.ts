/**
 * MSW request handlers and payload fixtures for adapter integration tests.
 * Covers the API-Football endpoints used by the repositories (success),
 * TheSportsDB crest lookup, and the ESPN proxy Netlify Function. Error/
 * malformed variants are added per-test via `server.use(...)`.
 */
import { http, HttpResponse } from 'msw'

export const API_FOOTBALL_URL = 'https://v3.football.api-sports.io'

export const ESPN_PROXY_URL = '/.netlify/functions/espn-proxy'

/** ESPN-format team catalog — unordered on purpose (adapter must sort by name). */
export const espnTeamsPayload = {
  sports: [
    {
      leagues: [
        {
          teams: [
            { team: { id: '2900', displayName: 'Millonarios', logos: [{ href: 'https://c.com/mil.png' }] } },
            { team: { id: '2893', displayName: 'Atlético Nacional', logos: [{ href: 'https://c.com/an.png' }] } },
          ],
        },
      ],
    },
  ],
}

/**
 * One FINISHED (with score) + one upcoming event. Fixed far-past/far-future
 * dates keep the next ">= now" and the results "< now" logic clock-independent.
 */
export const espnScoreboardPayload = {
  events: [
    {
      id: '1001',
      date: '2000-01-01T20:00:00Z',
      status: { type: { name: 'STATUS_FULL_TIME' } },
      competitions: [
        {
          competitors: [
            { homeAway: 'home', team: { id: '2893', displayName: 'Atlético Nacional' }, score: '2' },
            { homeAway: 'away', team: { id: '2900', displayName: 'Millonarios' }, score: '1' },
          ],
        },
      ],
    },
    {
      id: '1002',
      date: '2099-01-01T20:00:00Z',
      status: { type: { name: 'STATUS_SCHEDULED' } },
      competitions: [
        {
          competitors: [
            { homeAway: 'home', team: { id: '2900', displayName: 'Millonarios' }, score: null },
            { homeAway: 'away', team: { id: '2893', displayName: 'Atlético Nacional' }, score: null },
          ],
        },
      ],
    },
  ],
}

/** Single-fixture summary (GET /summary?event=<id>) for the same match as event 1001. */
export const espnSummaryPayload = {
  header: {
    competitions: [
      {
        id: '1001',
        date: '2000-01-01T20:00:00Z',
        status: { type: { name: 'STATUS_FULL_TIME' } },
        competitors: [
          { homeAway: 'home', team: { id: '2893', displayName: 'Atlético Nacional' }, score: '2' },
          { homeAway: 'away', team: { id: '2900', displayName: 'Millonarios' }, score: '1' },
        ],
      },
    ],
  },
}

export const teamsPayload = {
  response: [
    { team: { id: 2893, name: 'Atlético Nacional', logo: 'https://c.com/an.png' } },
    { team: { id: 2900, name: 'Millonarios', logo: 'https://c.com/mil.png' } },
  ],
}

export const fixturesPayload = {
  response: [
    {
      fixture: { id: 1001, date: '2026-08-10T20:00:00Z', status: { short: 'FT' } },
      teams: { home: { name: 'A' }, away: { name: 'B' } },
      goals: { home: 2, away: 1 },
    },
    {
      fixture: { id: 1002, date: '2026-08-16T22:00:00Z', status: { short: 'NS' } },
      teams: { home: { name: 'B' }, away: { name: 'A' } },
      goals: { home: null, away: null },
    },
  ],
}

/** All FINISHED fixtures → a team with no upcoming match (empty next state). */
export const finishedOnlyPayload = {
  response: [
    {
      fixture: { id: 1001, date: '2026-08-10T20:00:00Z', status: { short: 'FT' } },
      teams: { home: { name: 'A' }, away: { name: 'B' } },
      goals: { home: 2, away: 1 },
    },
    {
      fixture: { id: 1002, date: '2026-08-09T20:00:00Z', status: { short: 'FT' } },
      teams: { home: { name: 'B' }, away: { name: 'A' } },
      goals: { home: 0, away: 0 },
    },
  ],
}

/** All not-started fixtures → team with no FINISHED results (empty results state). */
export const scheduledOnlyPayload = {
  response: [
    {
      fixture: { id: 2002, date: '2026-08-16T22:00:00Z', status: { short: 'NS' } },
      teams: { home: { name: 'B' }, away: { name: 'A' } },
      goals: { home: null, away: null },
    },
  ],
}

export const THESPORTSDB_SEARCH_URL = 'https://www.thesportsdb.com/api/v1/json/:key/searchteams.php'
const theSportsDbPayload = { teams: [{ idTeam: '1', strTeamBadge: 'https://c.com/an-badge.png' }] }

export const handlers = [
  http.get(`${API_FOOTBALL_URL}/teams`, () => HttpResponse.json(teamsPayload)),
  http.get(`${API_FOOTBALL_URL}/fixtures`, ({ request }) => {
    const id = new URL(request.url).searchParams.get('id')
    if (id !== null) {
      const match = fixturesPayload.response.find((item) => String(item.fixture.id) === id)
      return HttpResponse.json({ response: match === undefined ? [] : [match] })
    }
    return HttpResponse.json(fixturesPayload)
  }),
  http.get(THESPORTSDB_SEARCH_URL, () => HttpResponse.json(theSportsDbPayload)),
  http.get(ESPN_PROXY_URL, ({ request }) => {
    const apiPath = new URL(request.url).searchParams.get('path')
    if (apiPath === '/teams') return HttpResponse.json(espnTeamsPayload)
    if (apiPath === '/scoreboard') return HttpResponse.json(espnScoreboardPayload)
    if (apiPath === '/summary') return HttpResponse.json(espnSummaryPayload)
    return new HttpResponse(null, { status: 404 })
  }),
]