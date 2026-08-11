/**
 * Pure Spanish date formatting for the fixture card (spec fixtures-data: the
 * kickoff datetime must be presented in Spanish). Deterministic: always
 * America/Bogotá local time (UTC-5, no DST), 12-hour with AM/PM, no
 * locale-dependent formatting so tests are stable in any environment.
 */
import { describe, expect, it } from 'vitest'
import { formatKickoffSpanish } from './dates'

describe('formatKickoffSpanish', () => {
  it('formats an evening kickoff with weekday, day, month and Bogotá time', () => {
    expect(formatKickoffSpanish('2026-08-15T22:00:00Z')).toBe(
      'sábado, 15 de agosto · 5:00 p. m.',
    )
  })

  it('shifts the weekday to the previous day for late-UTC kickoffs (Bogotá is UTC-5)', () => {
    expect(formatKickoffSpanish('2026-08-16T00:30:00Z')).toBe(
      'sábado, 15 de agosto · 7:30 p. m.',
    )
  })

  it('formats a January kickoff with the Spanish month name', () => {
    expect(formatKickoffSpanish('2026-01-03T20:00:00Z')).toBe(
      'sábado, 3 de enero · 3:00 p. m.',
    )
  })

  it('renders Bogotá midnight and noon as 12 with the right meridiem', () => {
    expect(formatKickoffSpanish('2026-08-16T05:00:00Z')).toBe(
      'domingo, 16 de agosto · 12:00 a. m.',
    )
    expect(formatKickoffSpanish('2026-08-16T17:00:00Z')).toBe(
      'domingo, 16 de agosto · 12:00 p. m.',
    )
  })
})
