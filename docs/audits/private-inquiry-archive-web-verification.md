# Private inquiry archive and recorded reply history

Actual buyer and supplier inquiry views now query the complete private archive
using the existing server search/status/cursor contract. They preserve original
filed product context and render actual recorded replies, including earlier
pages and explicitly marked legacy coverage gaps.

Verified with actual styled Chromium components, actual API route handlers,
cookie-only synthetic buyer/supplier accounts and two copied disposable SQLite
fixtures. External requests were blocked.

- Buyer archive: 108 real saved synthetic inquiries; seller own archive: 107.
  Both started with 30, keyboard-loaded 60, 90 and their respective complete
  unique total without duplicates. A prior title/exact ID, prior response
  literal and original product SKU found archived rows beyond the first page.
  Search reset continuation; closed filter was exact. The buyer's additional
  peer-supplier query was visible only to the buyer, not the other supplier's
  queue.
- Buyer and seller history displayed exactly 21 previously recorded responses
  (20 + one older), preserving original filed 25-piece bundle context despite
  edited live catalog pack. Legacy saved response was marked as such and
  missing earlier history was explicitly not inferred.
- Seller recorded one new actual response and retried identical text; the
  saved reply row count increased from 21 to 22, not 23.
- Settled buyer and seller archive/history views reflowed at 320, 360, 768
  and 1440 CSS pixels without horizontal document overflow. Scoped
  TypeScript and browser/server fixture bundles passed.
- Archive reads did not mutate private inquiry/reply or commercial ledger
  rows. Reply action changed only actual local inquiry/reply records;
  no order or payment was created.

Limitations: local component and handler evidence, not production, physical
devices, cross-browser or translation completeness. Product/store private
inquiry submission is a separate verification slice.
