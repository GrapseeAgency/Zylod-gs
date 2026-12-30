/** The commercial record's date is the order placement, not a claimed
 * invoice issuance date. Use Dhaka calendar boundaries consistently. */
export function statementOrderDate(confirmed: string | null | undefined, lang: 'en' | 'bn' = 'en'): string {
  const date = confirmed ? new Date(confirmed) : null
  if (!date || !Number.isFinite(date.getTime())) return lang === 'bn' ? 'তারিখ নথিভুক্ত নেই' : 'Date not recorded'
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-BD', {
    timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric',
  }).format(date)
}
