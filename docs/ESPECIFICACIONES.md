# Colombia Match Predictor — Guía Técnica Completa del Proyecto

> **Qué es**: una app web de portafolio que predice resultados del fútbol colombiano (Liga BetPlay DIMAYOR — Primera A) con estadísticas. El usuario elige un equipo por su escudo, ve su próximo partido, obtiene una predicción **1X2 explicable en español** ("Gana Atlético Nacional (48%)") y comprueba en un historial local si acertaron sus últimas 5 predicciones.
>
> **Stack en una frase**: frontend SPA en **React 19 + Vite 6 + TypeScript strict + Tailwind v4**, estado server con **TanStack Query**, estado global con **Zustand**, lógica pura en capas **Clean (domain → application → infrastructure → ui)** con **inyección de dependencias**, datos deportivos desde **ESPN (temporada 2026, sin key, vía una Netlify Function proxy)**, API-Football (dev-only, con key) o una fuente mock, validación con **Zod** y despliegue en **Netlify**.
>
> **Audiencia**: esta guía está escrita para un desarrollador junior que debe poder **defender este proyecto en una entrevista** y trabajar solo sobre el código. Por eso explica el QUÉ, el CÓMO y, sobre todo, el POR QUÉ de cada decisión.

---

## 1. ¿Qué es Colombia Match Predictor y qué problema resuelve?

### El problema

Quieres una app que **prediga partidos de fútbol y explique por qué**: no un "1" o "2" crudo, sino una frase en español con la probabilidad. Además quieres que sea honesta: que **mida sus propios aciertos** en el tiempo. Eso implica cuatro piezas:

- **Datos deportivos reales**: equipos, próximos partidos y resultados de la Liga BetPlay.
- **Un modelo de predicción**: algo que calcule qué tan fuerte es cada equipo y estime el resultado más probable.
- **Una explicación en español**: el usuario no debe leer notación de apuestas.
- **Un historial que se autovalide**: cada predicción guardada se compara contra el resultado real cuando el partido termina.

El gran problema con los datos reales: las APIs de fútbol **cobran o bloquean la temporada actual**. API-Football (plan Free) no sirve la temporada 2026 y limita a 100 peticiones/día. ¿Cómo consigues la temporada en curso **sin pagar**?

### La solución: ESPN (gratis) + proxy Netlify + modelo Poisson+Elo

ESPN expone la Liga BetPlay 2026 de forma **gratuita y sin key** en `site.api.espn.com`… pero el navegador **no puede** llamarla directo (CORS + Akamai lo bloquean). La solución tiene tres partes:

1. **Una Netlify Function (`espn-proxy.mjs`)**: el navegador llama a `/.netlify/functions/espn-proxy`, y la función reenvía la petición a ESPN con un User-Agent de navegador. Sin keys, sin cuota.
2. **Fuentes intercambiables por DI**: ESPN (default), API-Football (dev-only) y una fuente mock. La UI nunca sabe cuál está detrás.
3. **Un modelo determinista** Poisson + Elo en `src/domain/prediction/` que produce el 1X2 y su frase en español.

```
https://colombia-match-predictor.netlify.app
   └── seleccionas equipo → próximo partido + predicción + historial
```

### Estado del proyecto

El proyecto se construyó con **SDD** (spec-driven development, ver `openspec/`) en fases, cada una entregada como PR con su issue:

| Fase | Nombre | Estado |
|---|---|---|
| 1 | Scaffold & dominio | Completa (PR 2) |
| 2 | Modelo de predicción | Completa (PR 4) |
| 3a | Adaptadores + caché | Completa (PR 7–8) |
| 3b | Fuente mock + DI | Completa (PR 10) |
| 4 | UI responsive | Completa (PR 13–14) |
| 5 | Historial + reconciliación | Completa (PR 17–18) |
| — | Fix warnings de verify | Completa (PR 20) |
| — | README final | Completa (PR 22) |
| — | Favicon balón | Completa (PR 24, 28) |
| — | **Fuente ESPN 2026 en vivo** | Completa (PR 26) |
| — | **Kickoff hora Bogotá + reconcile por fixture** | Completa (PR 30) |

> Es decir: **todo está completo y desplegado**. La app consume la temporada 2026 real de ESPN. Las deudas técnicas honestas están documentadas en la sección 10 — úsalas para mostrar que conoces el código de verdad.

---

## 2. Arquitectura general

Este es el diagrama maestro del proyecto. Tómate el tiempo de leer cada flecha:

```
┌────────────────────────── NAVEGADOR ─────────────────────────┐
│                                                               │
│  UI React (TeamGrid, TeamCard, NextMatchCard,                 │
│             PredictionPanel, HistorySection)                  │
│        │                                                      │
│  Hooks TanStack Query (useTeams, useFixtures, usePrediction,  │
│                        useHistory)  + Zustand (equipo activo) │
│        │                                                      │
│  Capa application — casos de uso (useCases.ts,                │
│                      historyUseCase.ts)                       │
│        │                                                      │
│  Puertos (interfaces en data/ports.ts)                        │
│  TeamRepository · FixtureRepository · HistoryRepository       │
│        │  (solo tipos de domain cruzan esta frontera)         │
│  Capa infrastructure — adaptadores + caché + localStorage     │
│        │                                                      │
└────────┼──────────────────────────────────────────────────────┘
         │
         ├──► ESPN (default) ──► /.netlify/functions/espn-proxy
         │                          │  Netlify Function (v1 handler)
         │                          ▼
         │               site.api.espn.com (col.1, temporada 2026)
         │
         ├──► API-Football (dev, con key) ──► v3.football.api-sports.io
         │
         └──► TheSportsDB (escudos, key opcional)

         Todo esto lo arma una sola vez:
         ┌──────────────────────────────────────────────┐
         │  src/app/di.ts  (composition root)           │
         │  elige fuente → construye adaptadores →      │
         │  inyecta casos de uso → se los da a la UI    │
         └──────────────────────────────────────────────┘
```

### Explicación flecha por flecha

1. **Navegador → UI React**: la app es una SPA sin enrutado. El usuario ve el grid de equipos, toca uno, y la UI cambia a partido + predicción + historial.

2. **UI → hooks TanStack Query**: los componentes no hacen `fetch`. Usan hooks (`useTeams`, `useFixtures`, `usePrediction`, `useHistory`) que delegan en los casos de uso y manejan los estados `loading/error/data` + reintento.

3. **Hooks → capa `application`**: los casos de uso (`src/application/useCases.ts`, `historyUseCase.ts`) contienen la lógica de aplicación: qué datos pedir y cómo transformarlos. **No saben de dónde vienen los datos.**

4. **Casos de uso → puertos**: solo conocen las interfaces de `data/ports.ts` (`TeamRepository.getTeams()`, `FixtureRepository.getNextAndRecent(teamId)`, `getResultById(fixtureId)`). Este es el corazón del patrón: *la aplicación define el contrato, la infraestructura lo implementa*.

5. **Puertos → adaptadores**: los adaptadores (`infrastructure/espn/`, `infrastructure/api-football/`, `infrastructure/mock/`) implementan esos puertos. Aquí vive todo el I/O: fetch, Zod, caché, localStorage.

6. **Adaptadores → APIs externas**: ESPN vía el proxy Netlify; API-Football directo con key; TheSportsDB para escudos. El proxy es la única pieza "server" del proyecto.

7. **`src/app/di.ts` (composition root)**: único lugar donde se decide **qué fuente usar** y se arma todo. Por eso cambiar de fuente no toca ni una línea de la UI.

> **Mentor note — ¿por qué capas + DI en una app chica?**
> Aunque el proyecto es pequeño, separar domain/application/infrastructure/ui hace que la lógica de predicción sea **100 % pura** (sin I/O): se puede testear en milisegundos y mover de framework si algún día cambias de React. Y los puertos hacen que **las fuentes de datos sean intercambiables**: cuando API-Football bloqueó la temporada 2026, se agregó ESPN **sin tocar la UI** (PR 26). Esa es la frase que debes poder defender: *la aplicación depende de contratos, no de proveedores*.

---

## 3. Cómo arrancar el proyecto en local

### Requisitos previos

- **Node.js 20+** y **npm 11+**.
- Nada más: no hay Docker, ni base de datos, ni backend local. (El proxy de ESPN existe en el deploy de Netlify; en local, la ruta `/.netlify/functions/espn-proxy` solo responde si levantas el CLI de Netlify con `npx netlify functions:serve`.)

### Paso a paso

```bash
# 1. Instalar dependencias
npm install

# 2. Arrancar el dev server de Vite
npm run dev
```

Abre la URL que imprime Vite (por defecto `http://localhost:5173`). La app arranca con la fuente **ESPN** por defecto — sin claves, sin configuración.

### Fuentes de datos en local (opcional)

| Fuente | Cómo activarla | Notas |
|---|---|---|
| **espn** (default) | `npm run dev` | Sin key. En local el proxy no existe salvo que corras `npx netlify functions:serve`; en Netlify (deploy) funciona directo. |
| **mock** | `DATA_SOURCE=mock npm run dev` | 8 equipos simulados en memoria; ideal para demos sin red. |
| **api-football** | `node scripts/manage-keys.mjs set API_FOOTBALL_KEY <key>` | Dev-only; el plan Free bloquea la temporada 2026. |

### Scripts de la raíz

```bash
npm run dev           # vite (dev server)
npm run build         # tsc --noEmit && vite build → dist/
npm run preview       # vite preview (sirve el build)
npm test              # vitest run (212 tests, 31 archivos)
npm run test:watch    # vitest (watch)
npm run typecheck     # tsc --noEmit (TypeScript strict)
npm run keys:set      # guardar una clave en .env
npm run keys:status   # ver claves configuradas
npm run keys:verify   # detectar fugas de claves en dist/ (exit ≠ 0 si hay)
```

> **Mentor note — `npm run build` es la validación real.**
> `build` corre `tsc --noEmit` **y** `vite build`: si el TypeScript strict no compila o el bundle no se genera, falla. Es lo que ejecuta Netlify en cada deploy. `typecheck` es solo la mitad.

---

## 4. Las capas: domain, application, infrastructure, ui

A diferencia de un monorepo con paquetes, este proyecto es una **app única organizada por capas**. La regla de dependencias es **una sola dirección**:

```
ui  →  application  →  domain
          ↑                ↑
     (puertos)         (modelos puros)
          ↓
   infrastructure  →  domain   (nadie importa hacia arriba)
```

| Capa | Carpeta | Qué vive ahí | ¿Puede hacer I/O? |
|---|---|---|---|
| **domain** | `src/domain/` | Tipos (`Team`, `Fixture`, `MatchResult`), errores tipados, modelo de predicción (Poisson+Elo), reconciliación del historial | ❌ No (lógica pura) |
| **application** | `src/application/` | Casos de uso (`useCases.ts`, `historyUseCase.ts`) y **puertos** (`data/ports.ts`) | ❌ Solo contrata con interfaces |
| **infrastructure** | `src/infrastructure/` | Adaptadores: ESPN, API-Football, mock, TheSportsDB, caché TTL, `historyRepository` (localStorage) | ✅ Todo el I/O |
| **ui** | `src/ui/` + `src/app/` + `src/store/` | Componentes React, hooks TanStack Query, `di.ts` (composition root), Zustand | ✅ Solo vía casos de uso |

### 4.1 El composition root (`src/app/di.ts`)

La decisión de fuente se toma **una sola vez al arrancar**, con esta regla unit-testable:

```
1. ¿Hay DATA_SOURCE configurada?         → úsala (espn | api-football | mock)
2. ¿Hay key de API-Football?             → api-football
3. Si no →                               → espn (default)
```

```ts
// src/app/di.ts (concepto)
export function selectDataSourceKind(config: ApiConfig): DataSourceKind {
  if (config.dataSource !== undefined) return config.dataSource
  if (config.apiFootballKey !== undefined) return 'api-football'
  return 'espn'
}
```

Cada fuente construye sus propios adaptadores pero expone **los mismos casos de uso**:

- `espn`: `createEspnClient()` → `createEspnRepository()` → caché-first **sin** presupuesto (gratis y sin tope).
- `api-football`: `createApiFootballClient()` → repositorio → caché-first **con** presupuesto diario (100 req/día).
- `mock`: datos en memoria (`createMockSource()`).

> **Mentor note — no hay fallback silencioso.**
> A propósito, **no** hay un "si ESPN falla, usa mock": un fallo de la fuente activa se muestra como **estado de error** en la UI, nunca como datos falsos silenciosos. Preferimos un error honesto a una predicción inventada.

### 4.2 Configuración (`src/infrastructure/config.ts`)

- En Node (scripts/build): `process.env.DATA_SOURCE`, `process.env.API_FOOTBALL_KEY`, `process.env.THESPORTSDB_KEY`.
- En el navegador: `import.meta.env.VITE_DATA_SOURCE` (la preferencia de fuente **no es secreto**, por eso sí puede ir al bundle).
- Los valores desconocidos de `DATA_SOURCE` se ignoran y el DI usa su default.

---

## 5. Los puertos: el "contrato" de la aplicación

Así como Shelf tiene `packages/shared` como contrato entre front y back, aquí los **puertos** (`src/application/data/ports.ts`) son el contrato entre la aplicación y los adaptadores. La aplicación depende de estas interfaces, **no** de una API concreta:

```ts
// src/application/data/ports.ts (completo)
export interface NextAndRecent {
  next: Fixture | null          // próximo partido del equipo (o null)
  results: MatchResult[]        // últimos N resultados FINISHED
}

export interface TeamRepository {
  getTeams(): Promise<Team[]>
}

export interface FixtureRepository {
  getNextAndRecent(teamId: string): Promise<NextAndRecent>
  /** Resultado a tiempo completo de UN fixture por id; null si no terminó/desconocido. */
  getResultById(fixtureId: string): Promise<MatchResult | null>
}
```

Y el tercer puerto, `HistoryRepository` (`src/infrastructure/historyRepository.ts`): `readAll()` + `upsert(record)` contra `localStorage`.

### Errores tipados (`src/domain/errors.ts`)

El proyecto nunca lanza strings: usa errores tipados que la UI puede distinguir:

| Error | Cuándo |
|---|---|
| `ValidationError` | La respuesta no cumple el esquema Zod / falta una key requerida |
| `ApiError` | Fallo de red o HTTP genérico en una API |
| `ApiRateLimitError` | Presupuesto diario casi agotado o HTTP 429 |

> **Mentor note — errores como parte del contrato.**
> Que la aplicación sepa *qué* falló (validación vs. red vs. cuota) permite decisiones distintas: reintentar un `ApiError`, mostrar "límite diario" en un `ApiRateLimitError`. Es una aplicación del principio *fail-fast con errores tipados*.

---

## 6. La "capa de datos": adaptadores, proxy y caché

### 6.1 El proxy ESPN (`netlify/functions/espn-proxy.mjs`)

El navegador **no puede** hablar con `site.api.espn.com` (CORS + Akamai). La solución es una **Netlify Function** que actúa de intermediario:

```
GET /.netlify/functions/espn-proxy?path=/scoreboard&dates=20260710-20261010
     │  (el navegador solo ve esto)
     ▼
fetch https://site.api.espn.com/apis/site/v2/sports/soccer/col.1/scoreboard?dates=...
     con header User-Agent: Mozilla/5.0
```

Detalles importantes:

- **Contrato v1**: `export async function handler(event)` devuelve `{ statusCode, headers, body }`. **No** uses `export default`: eso correría en el runtime v2 de Netlify, que solo acepta `Response` estándar (gotcha real, verificado con `netlify functions:serve`).
- El parámetro `path` lleva la ruta de la API ESPN; el resto de query params se reenvían tal cual.
- Errores: `400` si falta `path`, `502` si ESPN no responde.
- **Sin claves y sin cuota** — por eso es la fuente por defecto.

### 6.2 Adaptador ESPN (`src/infrastructure/espn/`)

| Archivo | Responsabilidad |
|---|---|
| `client.ts` | Fetch tipado al proxy (`ESPN_PROXY_BASE_URL = '/.netlify/functions/espn-proxy'`); errores de transporte → `ApiError` |
| `schemas.ts` | Esquemas **Zod** de las respuestas (teams, scoreboard, summary) |
| `repositories.ts` | Mapea los payloads validados a tipos de dominio |

Endpoints usados:

| Endpoint ESPN | Uso | Detalle |
|---|---|---|
| `/teams` | Catálogo de equipos | Ordenados alfabéticamente |
| `/scoreboard?dates=YYYYMMDD-YYYYMMDD` | Próximo partido + últimos 5 resultados | **Una sola llamada** con ventana −30d a +60d |
| `/summary?event=<fixtureId>` | Reconciliar historial | Resultado a tiempo completo de un fixture |

Mapeo de estados: `STATUS_SCHEDULED/PRE_GAME/TIMED → SCHEDULED`, `IN_PROGRESS → IN_PLAY`, `FULL_TIME → FINISHED`. **Los estados desconocidos (CANCELED/POSTPONED) se filtran**: un partido raro nunca rompe el feed. Los FINISHED sin marcador también se descartan.

> **Mentor note — una ventana, dos preguntas.**
> La ventana de scoreboard responde "¿cuál es el próximo partido?" y "¿cuáles fueron los últimos 5 resultados?" con una sola petición. Eso es intencional: menos llamadas = menos latencia y menos superficie de error.

### 6.3 Adaptador API-Football (`src/infrastructure/api-football/`)

- Base: `https://v3.football.api-sports.io`, key en header `x-apisports-key`, liga 239 (debe venir de la config, nunca del bundle).
- `client.ts` mapea HTTP 429 → `ApiRateLimitError`; cualquier otro fallo → `ApiError`.
- `repositories.ts` implementa los mismos puertos (incluido `getResultById` desde PR 30).
- `cachedRepository.ts` añade caché-first + presupuesto (ver 6.5).
- **Dev-only**: el plan Free no sirve la temporada 2026 ni los parámetros `last/next` — el motivo por el que ESPN pasó a ser el default.

### 6.4 TheSportsDB (escudos)

- `crestClient.ts`: `GET https://www.thesportsdb.com/api/v1/json/{key}/searchteams.php?t=<equipo>`.
- Key por defecto la pública de test (`'3'`), o `THESPORTSDB_KEY` si la configuras.
- Best-effort: si el servicio no responde o el equipo no existe → placeholder `https://placehold.co/96x96?text=?`. Pero si el payload **viola el contrato** → `ValidationError` (fail-fast).
- Escudos cacheados **30 días** (clave `crest:<nombre>`).

### 6.5 Caché y presupuesto

`src/infrastructure/cache/ttlCache.ts` es un caché TTL **en memoria** (un `Map` con `expiresAt`). El decorador `cacheFirst` lo usa así:

| Dato | Clave | TTL |
|---|---|---|
| Equipos | `teams` | 24 h |
| Próximo partido + resultados | `fixtures:<teamId>` | 15 min |
| Resultado individual | `result:<fixtureId>` | 15 min |
| Escudos | `crest:<nombre>` | 30 días |

**Presupuesto diario** (`dailyBudget.ts`) — solo API-Football:

- `maxPerDay = 100`, `minRemaining = 5`: cuando quedan menos de 5 llamadas, `assertAvailable()` lanza `ApiRateLimitError` **antes** de llegar al tope del proveedor.
- Cuenta por día en `localStorage` con clave `apiFootballBudget:YYYY-MM-DD`.
- `withBudgetGuard` cuenta la llamada **incluso si el fetch falla** (la petición ocurrió).
- **ESPN no usa presupuesto**: gratis y sin tope.

---

## 7. El frontend (`src/ui/`, `src/app/`, `src/store/`)

### 7.1 Estructura

```
src/
├── app/
│   ├── App.tsx              # composición de las secciones de la UI
│   ├── di.ts                # composition root (selección de fuente + casos de uso)
│   └── queryClient.ts       # cliente TanStack Query
├── store/teamSelection.ts   # Zustand: selectedTeamId
├── ui/
│   ├── TeamGrid.tsx / TeamCard.tsx     # catálogo con escudos (grid responsive 2/4/6)
│   ├── NextMatchCard.tsx               # próximo partido + kickoff en español
│   ├── PredictionPanel.tsx             # predicción 1X2 + botón guardar
│   ├── HistorySection.tsx              # últimas 5 predicciones + acierto H/(H+M)
│   ├── dates.ts                        # formatKickoffSpanish (Bogotá, 12h)
│   └── hooks/                          # useTeams, useFixtures, usePrediction, useHistory
└── main.tsx / index.css                # entrada y estilos Tailwind v4
```

### 7.2 Estado: TanStack Query + Zustand + useState

| Estado | Herramienta | Qué guarda |
|---|---|---|
| Datos de server (equipos, fixtures, historial) | **TanStack Query** | Cachea respuestas, estados loading/error, reintento |
| Selección global del equipo | **Zustand** | `selectedTeamId` |
| Estado local de componentes (formularios, paneles) | **useState** | UI efímera |

**Query keys** (claves de caché de TanStack Query):

| Hook | Query key | staleTime |
|---|---|---|
| `useTeams` | `['teams']` | 24 h |
| `useFixtures` | `['nextFixture', teamId]`, `['recentResults', teamId]` | 15 min |
| `useHistory` | `['history', teamId]` | 0 (se invalida al guardar) |

> **Mentor note — "server state" no va en Zustand.**
> Regla del proyecto: los datos que vienen del servidor viven en TanStack Query (que entiende de caché y de reintentos); Zustand solo guarda estado **global de la UI** (qué equipo está seleccionado). Mezclarlos produce dobles fuentes de verdad — un clásico error junior.

### 7.3 Fechas en hora de Bogotá (`src/ui/dates.ts`)

Colombia **no usa horario de verano**: Bogotá es fija en **UTC−5**. `formatKickoffSpanish(kickoffUtc)`:

- Toma el instante UTC, resta 5 h con **offset fijo** (`BOGOTA_UTC_OFFSET_MS`) y lee con getters `getUTC*`.
- Nunca usa la zona horaria de la máquina → **determinista en cualquier entorno** (clave para que los tests no dependan de dónde corren).
- Formato 12h español con meridiem en minúscula: `"sábado, 15 de agosto · 5:00 p. m."`.

### 7.4 Dependencias del frontend, una a una

| Paquete | Por qué se usa |
|---|---|
| `react` / `react-dom` (19) | La librería de UI. |
| `@tanstack/react-query` (5) | Server state: fetch, caché en memoria, estados, reintento. |
| `zustand` (5) | Estado global de UI (equipo seleccionado). |
| `zod` (4) | Validación de respuestas de las APIs en el borde. |
| `vite` (6) + `@vitejs/plugin-react` | Bundler y dev server. |
| `typescript` (5.7) | Tipado estricto. |
| `tailwindcss` (4) + `@tailwindcss/vite` | Estilos utilitarios. |
| `vitest` + Testing Library + `jsdom` | Tests unitarios y de componentes en DOM simulado. |
| `msw` (2) | Mock de red en los tests (intercepta fetch). |
| `eslint` + `typescript-eslint` | Lint. |

> **Nota**: **NO hay** router (SPA de una página), ni axios, ni librería de HTTP de datos.

---

## 8. Cómo se conectan las piezas (flujos completos)

### 8.1 Cargar los equipos

```
1. TeamGrid monta → useTeams() (TanStack Query, key ['teams'], staleTime 24h)
2. useTeams llama a useCases.getTeamCatalog()
3. El caso de uso llama al puerto TeamRepository.getTeams()
4. El adaptador (cache-first): ¿'teams' en caché < 24h? → sí: devuelve caché
                                        → no: llama a la fuente activa
   (ESPN vía proxy / API-Football con key / mock)
5. Respuesta validada con Zod (schemas.ts) → mapeo a Team[] (id, name, crestUrl)
6. TanStack Query expone { data, isLoading, isError, refetch }
7. TeamGrid muestra el grid 2/4/6 columnas; si falla → mensaje + botón "Reintentar"
```

### 8.2 Ver el próximo partido y predecir

```
1. Usuario toca un equipo → Zustand guarda selectedTeamId
2. usePrediction(teamId) se compone internamente de useFixtures(teamId)
3. useFixtures lanza dos queries: ['nextFixture', teamId] y ['recentResults', teamId]
   → casos de uso getNextFixture / getRecentResults
4. Cualquiera de los dos llama al puerto FixtureRepository.getNextAndRecent(teamId)
   → el adaptador (cache-first, 15 min) trae { next, results }
5. buildPredictionFromRecent(results) (hook, composición pura):
   - Si el equipo no tiene resultados recientes → prediction = null (sin forma, no se inventa)
   - Si tiene: computeStrengths() → attack/defense/elo del equipo
6. computePrediction() (domain, puro) calcula:
   lambdaHome = avgGolesCasa(1.35) × attack × defRival × ventajaCasa(1.15) × eloFactor(Δelo)
   lambdaAway = avgGolesFuera(1.15) × attackRival × defLocal × eloFactor(Δelo inverso)
   independentPoisson1X2 → probabilidades + marcador más probable
   deriveOutcome -> 1X2 (empates dentro de tolerancia 1e-9 → 'X')
7. buildRationale(outcome) → frase en español
8. PredictionPanel muestra "Gana Atlético Nacional (48%)" + botón "Guardar predicción"
```

> **Mentor note — el modelo compara contra un rival neutral.**
> Honestidad técnica: las fortalezas se calculan **solo del equipo seleccionado** y el rival se modela con un perfil neutro (`DEFAULT_NEUTRAL_STRENGTHS` = attack 1, defense 1, elo 1200). No hay forma del rival real en el modelo. Es una simplificación clara, no un bug — si algún día quieres predicciones por enfrentamiento, ahí está la mejora.

### 8.3 Historial y reconciliación

```
1. HistorySection monta → useHistory(teamId) (key ['history', teamId])
2. La query llama a history.reconcileHistory(teamId)
3. reconcileHistory lee los registros de localStorage (HistoryRepository.readAll)
4. Para CADA registro 'pending' consulta SU propio resultado:
   FixtureRepository.getResultById(fixtureId)
   - ESPN: GET /summary?event=<fixtureId> vía proxy
   - ¿404 o status ≠ FULL_TIME? → null → el registro sigue 'pending'
   - ¿FULL_TIME con marcador? → MatchResult → compara 1X2 real vs. predicho → hit/miss
5. countHistory(records) → { hit, miss, pending } y la métrica H/(H+M)
6. Guardar una predicción → recordPrediction → upsert en localStorage
   (dedupe por fixtureId, corrupt-safe) → invalidateQueries(['history']) → refetch
```

> **Mentor note — reconciliación por fixture, no por ventana.**
> Antes (PR 17–18) el historial se reconciliaba contra los últimos 5 resultados del equipo seleccionado, y los registros quedaban atascados en "Pendiente". Desde PR 30 cada registro pendiente se resuelve **contra su propio fixture** con `getResultById` — incluso con `teamId` null (todo el backlog). Es la diferencia entre adivinar y verificar.

---

## 9. Seguridad

| Capa | Mecanismo |
|---|---|
| **Higiene de claves en el bundle** | Las claves **nunca** llevan prefijo `VITE_` (Vite inyecta al bundle público solo las `VITE_*`). `API_FOOTBALL_KEY` y `THESPORTSDB_KEY` se leen solo vía `process.env` (Node/build). |
| **Datos sensibles en disco** | `.env` ignorado en git, permisos `0600`. |
| **Verificación de fugas** | `npm run keys:verify` (scripts/manage-keys.mjs) revisa que ninguna clave esté en `dist/`; exit ≠ 0 si detecta una. |
| **Preferencia de fuente** | `DATA_SOURCE` **no es un secreto** → puede ir como `VITE_DATA_SOURCE` al bundle. |
| **Validación en el borde** | **Zod** valida toda respuesta de API antes de entrar al dominio; violación → `ValidationError`. |
| **Errores tipados** | `ApiError` / `ApiRateLimitError` permiten decisiones distintas en la UI (reintentar vs. "límite alcanzado"). |
| **Sin fallback silencioso** | Un fallo de la fuente activa se muestra como error; nunca datos mock inventados. |
| **Proxy como frontera** | La única pieza server valida `path` (400 si no empieza con `/`) y no expone claves al navegador. |
| **Superficie mínima** | Sin backend propio: el historial vive en `localStorage`, no hay cuentas ni datos personales. |

> **Mentor note — por qué el proxy mejora la seguridad.**
> El proxy aísla el cambio de API en un solo lugar y, además, el navegador nunca ve la URL real de ESPN ni sabe qué fuente hay detrás. Si mañana ESPN cambia su dominio, solo tocas `espn-proxy.mjs` — ni client, ni repos, ni UI.

---

## 10. Rincones oscuros y deudas técnicas conocidas

> Esta sección es **oro para la entrevista** (y para tu propio trabajo). Nada de esto es "un proyecto roto": son decisiones, límites y TODOs **documentados**. Reconocerlos con precisión demuestra que conoces el código de verdad.

1. **Caché en memoria, no persistente**: `ttlCache` es un `Map` y TanStack Query también vive en memoria. Al recargar la página, equipos/fixtures se re-piden (el historial y el presupuesto sí persisten en `localStorage`).
2. **Mock incompleto**: solo 8 de los 20 equipos de la Liga BetPlay y **sin escudos** (`crestUrl: null`). Sirve para demos y tests, no para producción.
3. **Ventana ESPN −30d/+60d**: si un equipo no tiene fixture dentro de la ventana, `next` es `null` y no se muestra "próximo partido". Es la naturaleza del scoreboard, no un bug.
4. **Predicción sin forma**: sin resultados recientes, `buildPredictionFromRecent` devuelve `null` y el panel queda vacío — no se inventa una predicción, pero la UX depende de que el equipo haya jugado.
5. **Rival neutral**: la predicción no usa la forma del rival real (ver mentor note de 8.2). Es la limitación known más honesta del modelo.
6. **Pendientes que no resuelven**: un fixture que devuelve 404 en `/summary` (partido cancelado/viejo) queda `pending` para siempre; `H/(H+M)` **ignora** los pendientes en el denominador.
7. **Sin CI propio**: Netlify corre `npm run build` (tsc + vite build) pero **no corre los tests**; `npm test` es local. Un CI con tests en GitHub Actions es una mejora pendiente.
8. **Offset fijo UTC−5**: correcto hoy (Colombia sin DST), pero `dates.ts` asume el offset — si la política horaria cambiara, habría que ajustar `BOGOTA_UTC_OFFSET_MS`.
9. **API-Football dev-only**: el plan Free bloquea la temporada 2026 y `last/next`; por eso ESPN es el default y API-Football es un adaptador "de respaldo" sin uso en producción.
10. **Historial frágil por diseño**: sin cuentas ni backend; borrar `localStorage` (o el modo incógnito) pierde el historial. La clave `predictionHistory` es compartida por origen.
11. **Test key de TheSportsDB**: por defecto usa la key pública `'3'`; los escudos son best-effort y algunos equipos caen al placeholder.
12. **Dependencia del runtime v1 de Netlify**: `espn-proxy.mjs` usa el contrato `handler` v1; si Netlify deprecara v1 habría que migrar a `export default` con `Response` estándar.

---

## 11. Glosario rápido

| Término | Definición sencilla |
|---|---|
| **1X2** | Mercado de apuesta: 1 = gana local, X = empate, 2 = gana visitante. |
| **Poisson** | Distribución de probabilidad usada para estimar goles esperados. |
| **Elo** | Sistema de puntuación que mide la fuerza relativa de los equipos. |
| **Fixture** | Un partido programado, con id, equipos, kickoff y estado. |
| **Reconciliación** | Comparar cada predicción guardada contra el resultado real. |
| **Caché-first** | Primero busca en caché; solo si no hay dato, va a la API. |
| **Fail-fast** | Fallar temprano y con error claro en vez de seguir y fallar tarde. |
| **Puerto** | Interfaz que define qué necesita la app (contrato); el adaptador la implementa. |
| **DI (inyección de dependencias)** | Pasar dependencias por parámetro en vez de crearlas dentro; permite intercambiarlas. |
| **Composition root** | Único lugar donde se arma todo (`src/app/di.ts`). |
| **Netlify Function** | Función serverless (mini-backend) que corre en el edge de Netlify. |
| **Zod schema** | Definición del "contrato" de una respuesta API; valida y tipa. |
| **staleTime** | Cuánto tiempo TanStack Query considera "fresco" un dato sin re-pedirlo. |
| **TTL** | *Time To Live*: cuánto tiempo vive un dato en caché. |
| **localStorage** | Almacenamiento clave-valor del navegador, persistente entre recargas. |

---

## 12. Mapa de archivos clave

| Ruta | Qué es / qué hace |
|---|---|
| `netlify.toml` | Build (`npm run build`, publish `dist/`), funciones, redirect SPA. |
| `netlify/functions/espn-proxy.mjs` | Proxy v1 hacia `site.api.espn.com` (col.1); la única pieza server. |
| `package.json` | Scripts: dev/build/preview/test/typecheck/keys:*; deps de runtime y dev. |
| `.env.example` | Plantilla: `API_FOOTBALL_KEY`, `THESPORTSDB_KEY`, `DATA_SOURCE=espn`. |
| `scripts/manage-keys.mjs` | set/status/verify de claves en `.env`; detección de fugas en `dist/`. |
| `src/app/di.ts` | Composition root: `selectDataSourceKind` + construcción de fuentes/casos de uso. |
| `src/app/App.tsx` | Composición de las secciones de la UI. |
| `src/app/queryClient.ts` | Cliente TanStack Query. |
| `src/application/data/ports.ts` | Puertos: `TeamRepository`, `FixtureRepository`, `NextAndRecent`. |
| `src/application/useCases.ts` | Casos de uso de football (equipos, próximo partido, resultados). |
| `src/application/historyUseCase.ts` | `recordPrediction`, `reconcileHistory`, `readHistory`. |
| `src/domain/football/model.ts` | Tipos de dominio: `Team`, `Fixture`, `MatchResult`, `Prediction`, `PredictionRecord`. |
| `src/domain/prediction/predictor.ts` | `computePrediction`: λ local/fuera → Poisson → 1X2 → rationale. |
| `src/domain/prediction/strengths.ts` | `computeStrengths` + `eloFactor`. |
| `src/domain/prediction/language.ts` | Frases en español para el 1X2. |
| `src/domain/history/reconcile.ts` | `countHistory` (hit/miss/pending, H/(H+M)). |
| `src/infrastructure/config.ts` | Leo `DATA_SOURCE` / `VITE_DATA_SOURCE` y claves (solo Node). |
| `src/infrastructure/espn/client.ts` | Fetch tipado al proxy + errores → `ApiError`. |
| `src/infrastructure/espn/schemas.ts` | Zod: teams, scoreboard, summary. |
| `src/infrastructure/espn/repositories.ts` | Mapeo a dominio + ventana −30d/+60d + `getResultById`. |
| `src/infrastructure/api-football/client.ts` | Cliente v3 con key `x-apisports-key`, 429 → rate limit. |
| `src/infrastructure/api-football/cachedRepository.ts` | Decorador cache-first (+ presupuesto opcional); TTL 24h/15min. |
| `src/infrastructure/cache/ttlCache.ts` | Caché TTL en memoria. |
| `src/infrastructure/cache/dailyBudget.ts` | Presupuesto 100/día, min 5, clave `apiFootballBudget:YYYY-MM-DD`. |
| `src/infrastructure/mock/` | Fuente simulada (8 equipos) para demos/tests. |
| `src/infrastructure/thesportsdb/crestClient.ts` | Escudos best-effort, TTL 30 días, placeholder. |
| `src/infrastructure/historyRepository.ts` | `localStorage['predictionHistory']`, corrupt-safe, dedupe por fixture. |
| `src/ui/hooks/*` | useTeams, useFixtures, usePrediction, useHistory. |
| `src/ui/dates.ts` | `formatKickoffSpanish` (Bogotá UTC−5, 12h a. m./p. m.). |
| `src/store/teamSelection.ts` | Zustand: `selectedTeamId`. |
| `src/test/` | MSW server, handlers y setup de tests. |
| `openspec/specs/` | Specs SDD base: fixtures-data, match-prediction, prediction-history. |
| `README.md` | Documento oficial corto: stack, arranque, capacidades, comandos. |

---

*Documento redactado a partir del estado verificado del repositorio (src/, netlify/, scripts/, package.json, netlify.toml, .env.example y openspec). Es una guía para defensa técnica y trabajo autónomo: úsala como mapa, pero siempre confirma en el código antes de afirmar detalles finos.*
