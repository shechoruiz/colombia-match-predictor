/**
 * Pure Spanish date formatting for the fixture card (spec fixtures-data: the
 * kickoff datetime must be presented in Spanish). Deterministic: always
 * America/Bogotá local time (UTC-5, no DST) computed from the UTC instant with
 * a fixed offset and read via getUTC* accessors — never the host machine's
 * timezone, so tests are stable in any environment.
 */

const WEEKDAYS = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
] as const

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const

function padTwoDigits(value: number): string {
  return String(value).padStart(2, '0')
}

/** Colombia has no DST: Bogotá is fixed at UTC-5, so subtract 5h from the UTC instant. */
const BOGOTA_UTC_OFFSET_MS = 5 * 60 * 60 * 1000

/** 12-hour Spanish time: hour 0/12 map to 12, with lowercase "a. m."/"p. m.". */
function hour12Time(hour: number, minute: number): string {
  const hour12 = hour % 12 === 0 ? 12 : hour % 12
  const meridiem = hour < 12 ? 'a. m.' : 'p. m.'
  return `${hour12}:${padTwoDigits(minute)} ${meridiem}`
}

/** Renders an ISO kickoff as "sábado, 15 de agosto · 5:00 p. m." (Bogotá-local, Spanish). */
export function formatKickoffSpanish(kickoffUtc: string): string {
  const date = new Date(kickoffUtc)
  const local = new Date(date.getTime() - BOGOTA_UTC_OFFSET_MS)
  const weekday = WEEKDAYS[local.getUTCDay()]
  const month = MONTHS[local.getUTCMonth()]
  if (weekday === undefined || month === undefined) {
    return kickoffUtc
  }
  const day = local.getUTCDate()
  const time = hour12Time(local.getUTCHours(), local.getUTCMinutes())
  return `${weekday}, ${day} de ${month} · ${time}`
}