/**
 * App composition root (guía §8: pages orchestrate, hooks connect, components
 * render). Owns the grid→select→panel flow: teams from useTeams, the selected
 * team from the Zustand store, the prediction from usePrediction. Selecting a
 * team replaces the grid with a detail header (back button + team name); server
 * data never lives in local state — every selector reads from a hook.
 */
import type { FootballUseCases } from '../application/useCases'
import type { HistoryUseCases } from '../application/historyUseCase'
import { useEffect } from 'react'
import { useTeamSelection } from '../store/teamSelection'
import { HistorySection } from '../ui/HistorySection'
import { NextMatchCard } from '../ui/NextMatchCard'
import { PredictionPanel } from '../ui/PredictionPanel'
import { TeamGrid } from '../ui/TeamGrid'
import { useHistory } from '../ui/hooks/useHistory'
import { usePrediction } from '../ui/hooks/usePrediction'
import { useTeamDetail } from '../ui/hooks/useTeamDetail'
import { useTeams } from '../ui/hooks/useTeams'

export interface AppProps {
  useCases: FootballUseCases
  history: HistoryUseCases
}

export function App({ useCases, history }: AppProps): React.JSX.Element {
  const teams = useTeams(useCases)
  const selectedTeamId = useTeamSelection((state) => state.selectedTeamId)
  const selectTeam = useTeamSelection((state) => state.selectTeam)
  const prediction = usePrediction(selectedTeamId, useCases)
  const historyState = useHistory(selectedTeamId, history)
  const teamDetail = useTeamDetail(selectedTeamId, useCases)
  const hasSelection = selectedTeamId !== null
  const selectedTeam =
    selectedTeamId === null
      ? null
      : (teams.teams?.find((team) => team.id === selectedTeamId) ?? null)
  const selectedTeamName = selectedTeam !== null ? selectedTeam.name : selectedTeamId
  const detail = teamDetail.detail
  const detailVenueLine = detail === null ? null : venueLine(detail.city, detail.stadium)
  const detailRecordLine =
    detail === null ? null : recordLine(detail.recordSummary, detail.standingPosition)

  // Record the produced prediction so the history panel can validate it later
  // against the real result (spec prediction-history: "WHEN the prediction is
  // rendered THEN a record is persisted"). Dedupe by fixture id makes this
  // idempotent across re-renders. The deps are primitive values (not the
  // prediction object, which is a fresh reference every render) so the effect
  // only re-runs when the fixture or its predicted outcome actually change —
  // otherwise recording would invalidate history → refetch → re-render → loop.
  const recordedFixtureId = prediction.nextFixture?.id
  const recordedKickoffUtc = prediction.nextFixture?.kickoffUtc
  const recordedOutcome = prediction.prediction?.outcome
  useEffect(() => {
    const fixture = prediction.nextFixture
    const produced = prediction.prediction
    if (fixture === null || produced === null) return
    historyState.recordPrediction({
      fixtureId: fixture.id,
      home: fixture.home,
      away: fixture.away,
      kickoffUtc: fixture.kickoffUtc,
      predictedOutcome: produced.outcome,
    })
  }, [recordedFixtureId, recordedKickoffUtc, recordedOutcome, historyState.recordPrediction])

  return (
    <main className="mx-auto max-w-5xl min-h-screen bg-neutral-50 px-4 py-6 text-neutral-900">
      <header className="mb-6">
        <h1 className="text-2xl font-bold">Colombia Match Predictor</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Liga BetPlay DIMAYOR — selecciona un equipo para ver su próxima predicción.
        </p>
      </header>

      {hasSelection ? (
        <div className="mb-6">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => selectTeam(null)}
              aria-label="Regresar a la selección de equipos"
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              ← Regresar
            </button>
          </div>
          {hasSelection && selectedTeam !== null && !teamDetail.isError && (
            <div className="mt-4 rounded-xl border border-neutral-200 bg-white p-4">
              {teamDetail.isLoading ? (
                <div
                  aria-label="Cargando detalle del equipo"
                  className="h-24 w-full animate-pulse rounded-lg bg-neutral-100"
                />
              ) : (
                <div className="flex items-center gap-4">
                  {selectedTeam.crestUrl !== null ? (
                    <img
                      src={selectedTeam.crestUrl}
                      alt={`Escudo de ${selectedTeam.name}`}
                      className="h-12 w-12 object-contain"
                    />
                  ) : (
                    <span
                      aria-label="Escudo no disponible"
                      className="flex h-12 w-12 items-center justify-center rounded-full bg-neutral-100 text-xl font-bold text-neutral-400"
                    >
                      {selectedTeam.name.charAt(0)}
                    </span>
                  )}
                  <div className="flex flex-col gap-1">
                    <h2 className="text-lg font-bold text-neutral-900">{selectedTeamName}</h2>
                    <div className="flex flex-col gap-1 text-sm text-neutral-700">
                      {detailVenueLine !== null && <p>{detailVenueLine}</p>}
                      {detailRecordLine !== null && <p>{detailRecordLine}</p>}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <TeamGrid
          teams={teams.teams}
          isLoading={teams.isLoading}
          isError={teams.isError}
          onRetry={teams.refetch}
          onSelect={selectTeam}
        />
      )}

      {Boolean(hasSelection) && (
        <section className="mt-8 grid gap-6 lg:grid-cols-2">
          <NextMatchCard
            fixture={prediction.nextFixture}
            isLoading={prediction.isLoading}
            isError={prediction.isError}
            onRetry={prediction.refetch}
          />
        </section>
      )}

      <section className={Boolean(hasSelection) ? 'mt-8 grid gap-6 lg:grid-cols-2' : 'mt-8'}>
        <PredictionPanel
          prediction={prediction.prediction}
          homeName={prediction.homeName}
          awayName={prediction.awayName}
          isLoading={prediction.isLoading}
          isError={prediction.isError}
          onRetry={prediction.refetch}
        />
      </section>

      <section className="mt-8">
        <HistorySection
          records={historyState.records}
          summary={historyState.summary}
          isLoading={historyState.isLoading}
          isError={historyState.isError}
          onRetry={historyState.refetch}
        />
      </section>
    </main>
  )
}

/** "Valledupar · Estadio Armando Maestre Pavajeau" (either side may be null). */
function venueLine(city: string | null, stadium: string | null): string | null {
  const cityPart = city
  const stadiumPart = stadium === null ? null : `Estadio ${stadium}`
  if (cityPart === null && stadiumPart === null) return null
  return [cityPart, stadiumPart].filter((part): part is string => part !== null).join(' · ')
}

/** "Récord: 0G-1E-2P · 15.º en Liga BetPlay DIMAYOR" from the W-T-L summary. */
function recordLine(recordSummary: string | null, standingPosition: number | null): string | null {
  if (recordSummary === null) return null
  const parts = recordSummary.split('-')
  const summary =
    parts.length === 3 ? `Récord: ${parts[0]}G-${parts[1]}E-${parts[2]}P` : `Récord: ${recordSummary}`
  const standing =
    standingPosition === null ? null : `${standingPosition}.º en Liga BetPlay DIMAYOR`
  return standing === null ? summary : `${summary} · ${standing}`
}
