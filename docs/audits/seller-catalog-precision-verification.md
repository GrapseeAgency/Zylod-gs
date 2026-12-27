# Seller catalog: exact purchase terms and measured weight

Scope: seller listing create/edit, variant matrix, pricing tiers and bulk-price update. The stored base unit, bundle, MOQ, stock and prices use the purchased unit. Shipping weight is seller-entered measured kg for that entire purchased unit. No physical inventory, carrier, production service or real money was used.

## Before and after

An actual previous-handler fixture accepted values that could not be represented on the marketplace purchasing grid, normalized a small positive measured weight to zero, and accepted a maximum order quantity below MOQ. A styled browser confirmed that plain pieces hid the real optional pack field, choosing a generic bundle supplied an unmeasured default pack, and a packed weight label described the base unit instead of the purchase pack.

Current fresh creates and full edits validate the original JSON decimal tokens before number conversion and before normalization, with the same in-memory contract for seller forms:

- Exact positive BDT amounts and purchasing quantities use hundredths; nonnegative stock and threshold permit explicit zero. No excess nonzero decimal digits are silently rounded. Tier breaks can be fractional, across all purchasing units.
- Packs are explicit base-unit counts (at least one, hundredths). Blank or one represents a single base unit; larger values are the whole pack. A generic bundle unit does not imply a particular number of pieces. A stale measured weight is cleared in the form when its unit/pack basis changes.
- Measured kg is positive with up to three decimal places (grams) or blank/null if unknown. The form identifies the actual purchased pack and says configured delivery quotes use its measured weight, otherwise separate supplier shipping may be needed. It does not promise a real carrier or estimate missing weight.
- Maximum order quantity cannot be below MOQ. Variant parent stock is derived from the explicit child counts, not an unrelated root placeholder. Incomplete variant or tier entries cannot be silently dropped as if saved.
- Existing exact variant identities, inventory version checks, media, moderation and atomic creation receipt/audit behavior remain intact. Native corrected serializer emits explicit required arrays, even when empty. Valid unkeyed clients can still create independent listings.
- Existing bare-hash creation receipts can return their original historical response through the same original normalized request. New exact receipts use a distinct versioned fingerprint; malformed fresh requests cannot use legacy normalization to write a listing. Historical catalog and receipt values are not rewritten. Sellers with old off-grid terms should explicitly correct or remove them via the full editor; old amounts remain historical obligations rather than silently revised transactions.

## Evidence

- Actual previous-handler baseline: five local HTTP requests, persisted state checked; real styled previous form inspected without writing.
- Actual current handler: scripts/qa/seller-catalog-precision-smoke.mjs, **30 HTTP calls** passed with disposable SQLite and matching generated client. It verifies original decimal lexemes (including excess digits invisible after Float conversion), each type of invalid term, conflicting maximum/MOQ, exact valid reads/writes, variant aggregate, create/audit/receipt invariants and actual corrected native wire shapes. No orders or payments.
- Existing scripts/qa/listing-create-intent-smoke.mjs: **17 actual HTTP** checks passed on the same strict source, including actual synthetic PNG handling, exact child IDs, concurrent creation retry, original receipt after current metadata edit, distinct deliberate creates and real moderation.
- Genuine previous normalized receipt copied read-only to a disposable new DB: **six actual HTTP** checks; same historical request/key recovered the original response, changed request refused, invalid new keyed or unkeyed create refused, original hash/response/audit and current catalog remained unchanged.
- Actual styled isolated Chromium: real add product, edit product, variant matrix, pricing tier and bulk price pages, actual cookie-owned loopback API, original CSS, 320/360/768/1440 CSS-pixel widths on all five pages (**20 reflow checks**). Entered Bengali exact decimals and zero; off-grid price/weight/tier/MOQ or blank option stock did not trigger a write; valid create returned 201, the four real edits 200, and current listing retained the original option identity, measured 0.126kg pack, exact 1.75 MOQ and 21.25 BDT base price. This is an isolated real-component fixture, not full AppEntry/native/comprehensive browser signoff.
- Scoped TypeScript and browser bundle passed. The new guarded smoke is included in the existing production-mode launch runner. Combined candidate CI must pass at its exact commit before production readiness can be asserted.

The physical stock/pack/measurement values, actual courier configuration and settlement, real operator processes and production acceptance still need owner evidence.
