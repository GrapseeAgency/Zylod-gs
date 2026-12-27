/** Validate the actual Gregorian day independently of Date's rollover.
 * This does not interpret a timezone or add a future-day/cutoff policy. */
export function realCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

/** The legacy RFQ parser already accepts date-only and offset/UTC instants.
 * For an explicitly written ISO YYYY-MM-DD portion, reject an impossible
 * calendar day without changing the existing Date parsing/UTC semantics
 * of valid input (or other existing legacy Date formats). */
export function explicitRfqDeadlineCalendarValid(value: unknown) {
  if (typeof value !== 'string') return true
  const match = /^(\d{4}-\d{2}-\d{2})(?=$|[TtZz\s])/.exec(value.trim())
  return !match || realCalendarDate(match[1])
}
