/**
 * Component test for the App composition root (design: grid→select→panel via
 * TanStack Query + Zustand). Uses a QueryClientProvider and an injected set of
 * use cases; verifies the end-to-end flow the user sees.
 */
import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from './App'
import { useTeamSelection } from '../store/teamSelection'
import type { FootballUseCases } from '../application/useCases'
import type { HistoryUseCases } from '../application/historyUseCase'
import type { PredictionRecord, Team, TeamDetail } from '../domain/football/model'

const TEAMS: Team[] = [
  { id: '2893', name: 'Atlético Nacional', crestUrl: null },
  { id: '2900', name: 'Millonarios', crestUrl: null },
]

const TEAM_DETAIL: TeamDetail = {
  teamId: '2893',
  city: 'Valledupar',
  stadium: 'Armando Maestre Pavajeau',
  recordSummary: '0-1-2',
  standingPosition: 15,
}

function createHistory(overrides?: Partial<HistoryUseCases>): HistoryUseCases {
  let store: PredictionRecord[] = []
  const readHistory = vi.fn(() => store)
  const recordPrediction = vi.fn(
    (input: Parameters<HistoryUseCases['recordPrediction']>[0]): PredictionRecord => {
      const record: PredictionRecord = {
        fixtureId: input.fixtureId,
        home: input.home,
        away: input.away,
        kickoffUtc: input.kickoffUtc,
        predictedOutcome: input.predictedOutcome,
        model: 'poisson-elo-v1',
        createdAt: new Date().toISOString(),
        status: 'pending',
      }
      store = [
        ...store.filter((r) => r.fixtureId !== record.fixtureId),
        record,
      ]
      return { ...record }
    },
  )
  const reconcileHistory = vi.fn(async () => store)
  return { readHistory, recordPrediction, reconcileHistory, ...overrides }
}

function createUseCases(overrides?: Partial<FootballUseCases>): FootballUseCases {
  return {
    getTeamCatalog: vi.fn(async () => TEAMS),
    getNextFixture: vi.fn(async () => ({
      id: '6101',
      home: 'Millonarios',
      away: 'Atlético Nacional',
      kickoffUtc: '2026-08-15T22:00:00Z',
      status: 'SCHEDULED' as const,
    })),
    getRecentResults: vi.fn(async () => [
      { fixtureId: '6001', kickoffUtc: '2026-07-12T23:00:00Z', homeGoals: 3, awayGoals: 1, outcome: '1' as const },
      { fixtureId: '6002', kickoffUtc: '2026-07-13T21:00:00Z', homeGoals: 2, awayGoals: 0, outcome: '1' as const },
    ]),
    getTeamDetail: vi.fn(async () => ({ ...TEAM_DETAIL })),
    ...overrides,
  }
}

function renderApp(useCases: FootballUseCases, history: HistoryUseCases = createHistory()): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <App useCases={useCases} history={history} />
    </QueryClientProvider>,
  )
}

describe('App', () => {
  beforeEach(() => {
    useTeamSelection.setState({ selectedTeamId: null })
  })

  it('shows an empty history panel before any prediction and records after one', async () => {
    const history = createHistory()
    renderApp(createUseCases(), history)
    const user = userEvent.setup()

    expect((await screen.findAllByText('Historial de predicciones')).length).toBeGreaterThan(0)

    await user.click(await screen.findByRole('button', { name: /Atlético Nacional/ }))
    await screen.findByText(/Marcador:/)

    expect(await screen.findByText(/Millonarios vs Atlético Nacional/)).toBeInTheDocument()
    expect(history.recordPrediction).toHaveBeenCalled()
  })

  it('records a prediction exactly once per fixture, not on every render', async () => {
    const history = createHistory()
    renderApp(createUseCases(), history)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /Atlético Nacional/ }))
    await screen.findByText(/Marcador:/)
    await waitFor(() => expect(history.recordPrediction).toHaveBeenCalledTimes(1))
  })

  it('renders the team grid and an empty prediction before any selection', async () => {
    renderApp(createUseCases())
    await waitFor(() => expect(screen.getByText('Atlético Nacional')).toBeInTheDocument())
    expect(
      screen.getByText('Selecciona un equipo para ver su predicción.'),
    ).toBeInTheDocument()
  })

  it('shows the next match + prediction after selecting a team', async () => {
    renderApp(createUseCases())
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /Atlético Nacional/ }))

    expect(await screen.findByRole('button', { name: /Regresar/ })).toBeInTheDocument()
    const nextMatchCard = await screen.findByLabelText('Próximo partido')
    expect(within(nextMatchCard).getByText(/Millonarios/)).toBeInTheDocument()
    expect(await screen.findByText(/sábado, 15 de agosto/)).toBeInTheDocument()
    expect(await screen.findByText(/Marcador:/)).toBeInTheDocument()
    expect(screen.getByText(/Gana /)).toBeInTheDocument()
  })

  it('shows the venue and current record under the team title after selecting', async () => {
    renderApp(createUseCases())
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /Atlético Nacional/ }))

    expect(await screen.findByText(/Valledupar/)).toBeInTheDocument()
    expect(await screen.findByText(/Estadio Armando Maestre Pavajeau/)).toBeInTheDocument()
    expect(await screen.findByText(/Récord: 0G-1E-2P/)).toBeInTheDocument()
    expect(await screen.findByText(/15\.º en Liga BetPlay DIMAYOR/)).toBeInTheDocument()
  })

  it('hides the team grid after selecting a team and returns to it via Regresar', async () => {
    renderApp(createUseCases())
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /Atlético Nacional/ }))
    await screen.findByRole('button', { name: /Regresar/ })

    expect(screen.queryByRole('button', { name: /Atlético Nacional/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Regresar/ }))

    expect(await screen.findByRole('button', { name: /Atlético Nacional/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Regresar/ })).not.toBeInTheDocument()
  })

  it('shows the grid error and retries when the catalog fails', async () => {
    const getTeamCatalog = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(TEAMS)
    const useCases = createUseCases({ getTeamCatalog })
    renderApp(useCases)

    expect(
      await screen.findByText('No se pudo cargar el catálogo de equipos.'),
    ).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Atlético Nacional')).toBeInTheDocument()
  })
})