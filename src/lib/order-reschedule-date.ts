/** Recognize real Gregorian calendar dates without Date's rollover of an
 * impossible user-entered day. Keep the existing server-local future-day
 * policy and persisted Date representation; no new timezone/cutoff policy. */
export function realRescheduleCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

export type RescheduleCalendarEvidence = {
  requestedCalendarDate: string | null
  submittedCalendarInput: string | null
  calendarDateEvidence: 'recorded' | 'invalid_historical' | 'legacy_unknown'
}

/** Prior audit rows recorded the input text even when old Date parsing
 * normalized an invalid day. Use unique actual evidence only; never guess
 * an original calendar day from a persisted timestamp or other order. */
export function rescheduleCalendarEvidence(metadata: readonly (string | null)[]): RescheduleCalendarEvidence {
  const unknown: RescheduleCalendarEvidence = { requestedCalendarDate: null, submittedCalendarInput: null, calendarDateEvidence: 'legacy_unknown' }
  if (metadata.length !== 1 || !metadata[0]) return unknown
  try {
    const raw: unknown = JSON.parse(metadata[0])?.requestedDate
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return unknown
    if (realRescheduleCalendarDate(raw)) return { requestedCalendarDate: raw, submittedCalendarInput: raw, calendarDateEvidence: 'recorded' }
    return { requestedCalendarDate: null, submittedCalendarInput: raw, calendarDateEvidence: 'invalid_historical' }
  } catch { return unknown }
}
