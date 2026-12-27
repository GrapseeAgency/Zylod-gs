# Negotiated commercial statement web verification

The participant-facing order invoice, receipt and seller commercial statement dialog use the canonical authorized order statement API. The printable reference contains only actual RFQ/awarded quote/revision/conversion timestamp; historical link-only records show a request reference and explicitly unknown accepted terms. No private negotiations, competitor identity, new financial amount, tax number or implied dispatch proof are introduced. The statement itself is labeled commercial/order statement, not a tax invoice. Exact recorded BDT amounts remain unchanged by a USD browsing preference.

## Disposable verification

- Scoped strict TypeScript and production browser bundle compiled successfully. Real styled React page components used a local HTTP adapter dispatching the repository's actual authenticated Next request handlers against an isolated copy of the earlier real negotiated-order QA database. No external provider or production account.
- Buyer and fulfilling seller both loaded the actual two-line negotiated order: four invoice/receipt role/document combinations displayed the exact RFQ ID, accepted quote revision and conversion timestamp; the order amount was ৳350.00 despite USD browsing preference. Each reflowed at 320, 360, 768 and 1440 CSS px.
- All four commercial documents produced actual Chromium PDFs. Extracted text contained the exact order, RFQ and quote IDs; no fabricated TAX INVOICE heading. The statement explicitly does not certify statutory tax issuance. Print styling is scoped to the document rather than surrounding application navigation.
- Real unpaid buyer order detail routed to the statement. The paid/partial-only receipt modal intentionally did not offer a receipt on this unpaid order; its shared reference and exact BDT formatting were type checked, but a paid negotiated modal browser interaction was not manufactured for this fixture.
- Fulfilling seller cookie-only session opened the actual invoice management list and statement dialog; exact reference/charge and 320/360/768/1440 reflow passed. Historical synthetic record with the conversion audit proof deliberately removed rendered request-link-only evidence without inventing an accepted quote.
- Orders, suborders, order lines, payments, product/variant stock and cart records were unchanged across the continuation; all document checks are read-only. An initial copied database required schema synchronization and an overly broad PDF text check was narrowed to the heading rather than the truthful tax disclaimer; neither was an application defect.

This is local component/handler and actual print evidence, not deployment, statutory invoice, physical device, or full-site browser acceptance.
