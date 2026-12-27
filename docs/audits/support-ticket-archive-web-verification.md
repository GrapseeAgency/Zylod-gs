# Support ticket archive – web verification

The buyer's existing `support-tickets` route now opens the real owned ticket registry instead of redirecting to the Help Center. Buyer and seller archives use the verified support history API's exact ticket/status filters and stable cursor continuation; buyers can filter by an actual related order. Counts show the actual role-local registry, not only the currently displayed page. The existing admin registry remains distinct. The original Help Center and explicit contact methods remain available; no automatic message, contact, filing or invented response promise.

Existing buyer order details link to the actual order's ticket archive. Buyer and seller ticket details display the actual full reference and link back to the appropriate archive. The buyer filing form preserves explicit selected order context and supports the previously verified filing receipt retry. The generic support fallback now links to the existing filing and archive rather than wrongly claiming filing is unavailable. Added partial Bangla labels for the new navigation and archive states; actual ticket text and identifiers are preserved unchanged.

## Evidence

A disposable copy of the backend support archive fixture and actual loopback route handlers were used; no live ticket, order, payment, provider or outbound contact.

- Actual buyer Help Center keyboard navigation, 38 unique tickets across 30 + 8, real global counts and status filter, oldest exact reference and actual detail page, and order-detail related-order filter.
- Explicit local ticket submission from that related-order archive: the real committed HTTP 201 response was withheld from the browser, then identical retry returned the same ticket HTTP 200. The archive displayed two actual linked tickets, one new record, with no commerce mutation.
- Actual seller 107 unique own tickets across 30 + 30 + 30 + 17, older reference and detail, status filter, peer records absent. The admin registry retained all 111 relevant records and excluded the buyer/seller filing controls.
- Actual Bangla account preference rendered the translated archive labels while preserving stored records. Twenty document reflow checks at 320, 360, 768 and 1440 CSS pixels passed without horizontal page overflow.
- Scoped TypeScript and `git diff --check` passed. Browser verification used actual styled React page components and real compiled global CSS, Chromium and isolated real route handlers; it does not certify full deployed Next routing, every support screen, other browser engines, external delivery or physical-device accessibility.
