import { realCalendarDate } from './explicit-calendar-date'

/** The existing reschedule endpoint keeps its server-local future-day
 * policy and persisted Date representation. Calendar validation is shared. */
export const realRescheduleCalendarDate = realCalendarDate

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
