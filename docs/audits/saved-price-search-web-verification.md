# Buyer saved-price-search verification

The web search watch compares the currently listed base price in BDT, not a negotiated quote or a delivery notice. The comparison identifies the specific listing, its ordering unit or bundle, and MOQ. With no eligible catalog match there is no current comparison price. Requests are not presented as saved, paused or deleted before their API confirmation.

Checked in Chromium at 320 CSS pixels against the actual saved-search handlers on an isolated SQLite database (backend contract 72d0800). The rendered production React page used the real locale/account/navigation stores and a real disposable buyer session; this was a focused component and handler test, not a full production shell or physical handset.

- A Bengali target of ৯০০.২৫ was saved as ৳900.25. A matching listing at ৳899.75 per bundle of 50 pcs, MOQ 1 bundle, showed the exact minimum purchase unit and a positive base-price comparison.
- A search with no catalog match reported zero listings and no current comparison price, with no target-reached badge.
- Pause and delete went through the actual API and refreshed the matching state. A 3-decimal target was refused, keeping the form input and the existing search.
- Controls worked with the keyboard, and the 320-pixel page fit without horizontal overflow. Scoped TypeScript and lint passed.

No production searches, notifications, payments or supplier communications were used.

A second signed-in Chromium check at 320 px used two matching listings: one at ৳1.75 per piece (MOQ 10), another at ৳15 per 50-piece pack (MOQ 5 packs). The result identified the former as the lowest *listed number*, displayed its unit and MOQ, and did not call it the cheapest unit price or the best order. Listings with different bases are not interchangeable quotations.

The S72 consumer now expands real price groups for matching buying units instead of forcing the buyer to compare unlike packs. The same Chromium flow against real HTTP handlers added a second single-piece listing encoded with pack size 1 and a fourth legacy listing with an unknown basis. The first two piece listings formed one group (lowest ৳1.75/piece), the 50-piece pack formed a separate group (৳15/pack, MOQ 5 packs), and the unknown row was counted but not shown as comparable. The keyboard-opened group panel retained 320 px reflow.
