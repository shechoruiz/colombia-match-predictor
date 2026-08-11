# Colombia Match Predictor

App web de portafolio que predice resultados del fútbol colombiano (Liga BetPlay DIMAYOR — Primera A) con estadísticas. Selecciona el escudo de un equipo, mira su próximo partido, obtén una predicción 1X2 explicable en español y comprueba si aciertan tus últimas 5 predicciones.

**Sitio en vivo:** https://colombia-match-predictor.netlify.app

## Stack

| Capa | Tecnología |
|------|-----------|
| Frontend | React 19 + Vite 6 + TypeScript (strict) |
| Estado | TanStack Query (server) · Zustand (global) · `useState` (UI) |
| Estilos | Tailwind CSS v4 |
| Testing | Vitest + React Testing Library + MSW |
| Datos | ESPN (temporada 2026, sin key, vía función proxy de Netlify) · API-Football (dev-only, con key) · TheSportsDB (escudos) |
| Validación | Zod |
| Despliegue | Netlify (deploy continuo: vista previa por PR + producción en merge a `main`) + Netlify Functions (proxy ESPN) |

## Progreso

| Fase | Estado | PR |
|------|--------|----|
| **1. Scafold & dominio** | ✅ Completo | PR 2 |
| **2. Modelo de predicción** | ✅ Completo | PR 4 |
| **3a. Adaptadores + caché** | ✅ Completo | PR 7–8 |
| **3b. Fuente mock + DI** | ✅ Completo | PR 10 |
| **4. UI responsive** | ✅ Completo | PR 13–14 |
| **5. Historial + reconciliación** | ✅ Completo | PR 17–18 |
| Fix (warnings de verify) | ✅ Completo | PR 20 |
| **README final** | ✅ Completo | PR 22 |
| **Favicon balón** | ✅ Completo | PR 24, 28 |
| **Fuente ESPN (temporada 2026 en vivo)** | ✅ Completo | PR 26 |
| **Kickoff hora Bogotá (AM/PM) + reconcile por fixture** | ✅ Completo | PR 30 |
| **Detalle de equipo + navegación + caché persistente** | ✅ Completo | PR 36 |

## Arranque rápido

```bash
# Requisitos: Node 20+, npm 11+, CLI de Netlify

# Instalar dependencias
npm install

# Iniciar desarrollo con la fuente ESPN por defecto
# (netlify dev sirve tanto Vite como la función proxy espn-proxy)
npx netlify dev
```

> **Importante:** con la fuente ESPN (default) NO uses `npm run dev` a secas — Vite
> no sirve las Netlify Functions, la llamada a `/.netlify/functions/espn-proxy`
> cae al fallback SPA y el catálogo de equipos falla. `netlify dev` es el comando
> correcto. `npm run dev` sí sirve para las fuentes `mock` y `api-football`.

> La app arranca con la fuente **ESPN** por defecto: temporada 2026 en vivo, **sin necesidad de claves**. Las claves de API-Football son solo para desarrollo y nunca se publican en el bundle.

### Fuentes de datos

La fuente se elige una sola vez al arrancar, en `src/app/di.ts`, con este orden:

1. **`DATA_SOURCE` explícita** — `espn` (default) · `api-football` · `mock`
2. **Key de API-Football configurada** (sin `DATA_SOURCE`) → `api-football`
3. Sin nada de lo anterior → **`espn`** (default)

| Fuente | Descripción | Key | Límite |
|--------|-------------|-----|--------|
| `espn` (default) | Temporada 2026 de Primera A vía `site.api.espn.com` (slug `col.1`), a través de la función proxy `espn-proxy` | No | Sin cuota |
| `api-football` | Liga 239, dev-only | `API_FOOTBALL_KEY` | 100 req/día (guard de presupuesto) |
| `mock` | Simulación integrada (8 equipos) | No | — |

```bash
# (Opcional) Cambiar de fuente para desarrollo
DATA_SOURCE=mock npm run dev

# (Opcional) Configurar key de API-Football para datos reales
node scripts/manage-keys.mjs set API_FOOTBALL_KEY <key>
```

## Qué hace

| Capacidad | Descripción |
|-----------|-------------|
| `fixtures` | Próximo fixture y resultados recientes por equipo (solo Primera A) |
| `team-detail` | Al seleccionar un equipo: escudo, ciudad, estadio y récord actual (G-E-P + posición en la tabla) desde ESPN |
| `match-prediction` | Resultado 1X2 con probabilidad, explicado en español ("Gana Atlético Nacional (48%)"), con modelo híbrido Poisson + Elo |
| `prediction-history` | Últimas 5 predicciones validadas contra los resultados reales al tiempo completo, guardadas en `localStorage` (sin cuentas, sin backend); contador "N predicciones · M acertadas" |

Una predicción **acierta** cuando el resultado real al tiempo completo coincide con el predicho (1X2) — no el marcador exacto.

El kickoff se muestra en **hora local de Bogotá** (UTC-5, sin DST) en formato 12h español, p. ej. "sábado, 15 de agosto · 5:00 p. m.".

## Arquitectura

Clean, separada por capas — `domain/` (lógica pura), `application/` (casos de uso, puertos DI), `infrastructure/` (adaptadores de API, caché, localStorage), `ui/` (presentación).

La capa de UI depende solo de los casos de uso (`src/application/useCases.ts`), nunca de un adaptador: cambiar de fuente (ESPN ↔ API-Football ↔ mock) no toca la UI.

Para ESPN, el navegador nunca habla directo con `site.api.espn.com` (CORS + Akamai lo bloquean): la llamada pasa por la función `netlify/functions/espn-proxy.mjs`, que reenvía la petición con un User-Agent de navegador. Sin keys y sin cuota.

## Estructura

```
src/
├── domain/              # Tipos, errores, predictor y reconciliación (sin I/O)
│   ├── football/        # model (Fixture, MatchResult), errors
│   ├── prediction/      # strengths, poisson, predictor, language (español)
│   └── history/         # reconcile / countHistory (acierto hit/miss/pending)
├── application/         # Casos de uso con inyección de dependencias
│   ├── data/ports.ts    # TeamRepository, FixtureRepository (+ getResultById)
│   ├── useCases.ts      # football
│   └── historyUseCase.ts# recordPrediction, reconcileHistory, readHistory
├── infrastructure/      # Adaptadores: ESPN, API-Football, caché, mock, TheSportsDB
│   ├── espn/            # client (proxy), zod schemas, repositories (2026, sin key)
│   ├── api-football/    # Zod schemas, client, repositories, cache-first
│   ├── cache/           # ttlCache, persistentTtlCache (localStorage), dailyBudget (100 req/día, fail-fast)
│   ├── mock/            # Fuente simulada (8 equipos)
│   ├── thesportsdb/     # crestClient
│   └── historyRepository.ts  # localStorage (corrupt-safe, dedupe)
├── ui/                  # Presentación React + Tailwind
│   ├── TeamGrid, TeamCard, NextMatchCard, PredictionPanel, HistorySection
│   └── hooks/           # useTeams, useFixtures, usePrediction, useHistory, useTeamDetail
├── app/                 # Composition root: App, queryClient, selección de fuente (di.ts)
└── store/               # Zustand: selección de equipo

netlify/
└── functions/espn-proxy.mjs   # Proxy server-side de la API de ESPN (sin keys)
```

## Capacidades implementadas

- [x] **Catálogo de equipos** — escudos con grid responsive 2/4/6 columnas; estados cargando / error + reintentar / vacío
- [x] **Predicción 1X2** — modelo determinista Poisson + Elo con salida en español natural (nunca notación cruda 1X2)
- [x] **Fuente de datos configurable** — `espn` (default, 2026, sin key) · `api-football` (dev, con key) · `mock` (simulada)
- [x] **Proxy ESPN sin claves** — Netlify Function que aísla CORS/Akamai y cambia la fuente en un solo lugar
- [x] **Caché-first persistente** — equipos 24h, fixtures+resultados y detalle de equipo 15min; sobrevive recargas vía `localStorage`; presupuesto diario (100 req/día, fail-fast) solo en API-Football
- [x] **Kickoff en hora de Bogotá** — UTC-5 sin DST, 12h español con "a. m."/"p. m." (PR 30)
- [x] **Validación y errores tipados** — Zod en el borde; `ValidationError`, `ApiRateLimitError`, `ApiError`
- [x] **Historial** — cada predicción pendiente se reconcilia contra SU propio fixture (`getResultById`), acierto hit/miss/pending con `H/(H+M)`; `localStorage` a prueba de corrupción
- [x] **Detalle de equipo** — al seleccionar un escudo, la grilla se reemplaza por el detalle (escudo, nombre, ciudad/estadio, récord) con botón "← Regresar" a la selección
- [x] **Flujo responsive completo** — grid → selección → panel de predicción → historial
- [x] **Favicon balón** — SVG propio en `public/favicon.svg` (PR 24, 28)

## Seguridad (claves API)

Las claves nunca llevan prefijo `VITE_` (Vite solo inyecta en el bundle público las `VITE_*`), se guardan en `.env` ignorado en git con permisos `0600`, y `scripts/manage-keys.mjs verify` comprueba que ninguna clave se filtre en `dist/` (sale con código ≠ 0 si algo falla).

La preferencia de fuente (`DATA_SOURCE`) **no es un secreto**: por eso sí puede vivir en el bundle como `VITE_DATA_SOURCE` y en Node como `DATA_SOURCE`.

## Estándares del proyecto

Sigue una checklist personal (ver `guia-practicas-esenciales`): nombres que explican la intención, una responsabilidad por función, fallo rápido con errores tipados, sin `any`/`@ts-ignore`, DRY, separación de tipos de estado, componentes puros, estados explícitos de carga/error/vacío y tests de comportamiento (no de implementación).

## Comandos de calidad

```bash
npm test              # vitest (modo run)
npm run test:watch    # vitest (watch)
npm run typecheck     # TypeScript (strict)
npm run build         # tsc + vite build (validación real del frontend)
npm run keys:set      # guardar una clave en .env
npm run keys:status   # ver qué claves están configuradas
npm run keys:verify   # comprueba que no haya fugas de claves en dist/
```

## Notas de desarrollo

- `openspec/` guarda los artefactos SDD — el change archivado está en `openspec/changes/archive/2026-08-06-football-predictor/` y las specs de capacidad base en `openspec/specs/`.
- Convención de commits: conventional commits, una unidad de trabajo revisable por commit.
- Cada PR debe enlazar un issue aprobado y llevar exactamente una etiqueta `type:*`.
