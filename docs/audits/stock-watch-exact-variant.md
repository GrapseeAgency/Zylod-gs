# Exact watched stock, persisted alert state and real in-app receipt

Previously an actual valid watch for a zero-stock variant of a listing with another available variant returned aggregate stock in the detail view. The explicit existing alert sweep also completed that zero-variant watch and sent a false aggregate restock notice. A real seller edit moving stock from another option to the selected option (unchanged listing aggregate) did not fire the exact variant event, while list GET synthesized notified despite a persisted active watch and no notice. A separate actual product-level restock with both existing stock-alert preference channels disabled still recorded notified and a timestamp without creating a notice. All four defects reproduced against the prior actual handlers.

## Existing supported behavior

Stock alert list and detail now agree on the actual recorded selected variant's current stock and override price, or the actual listing stock/base price for listing-level watches. `status` and `lastNotifiedAt` reflect the stored watch, not a guess from positive stock. Additive `stockEvidence` is `exact_variant`, `listing` or `unknown`; current unit/bundle information is additive. An old selected variant whose ID was set null retains its recorded option label, unknown current evidence and `inStock:false`, never sibling or parent aggregate substitution. Legacy numeric zero fallback remains for existing clients only and is not evidence of an actual zero stock/price. Display unknown/unavailable for unknown evidence.

The existing event-driven product and variant hooks and explicit sweep now share one atomic recorded-watch/notice transition. Active listing and positive stock remain the current trigger (no new MOQ, stock reservation, price or fulfillment policy). A real selected option can restock even if aggregate stock is unchanged, using the same committed seller product edit and exact variant identity. A watch is marked notified, with the actual persisted in-app notice timestamp, only when existing preferences permit a real notification row in the same transaction. Both channels disabled means no notice and an unconsumed active watch; later existing evaluation after enabling preferences can create a real notice. Deliberate cancellation remains cancellation. Live broadcasts still occur after persistence only; no external provider, dispatch or immediate-delivery promise.

## Executed evidence

Standalone `scripts/qa/stock-watch-exact-variant-smoke.mjs` against actual buyer watch/list/detail, notification preferences/sweep, supplier listing/inventory and notification handlers, using isolated disposable SQLite and two independent local processes.

- Prior actual handlers: **4/4** reproductions above.
- Current: **9/9** actual checks including exact known variant and price, zero-variant sweep, real stock-neutral aggregate edit with original inventory revision, actual normal inventory hook racing two sweeps (one notification), both preferences disabled/no fabricated state, actual re-enable with one notice, cancelled watch, explicitly modeled old-schema SetNull variant history and no order/payment/refund/transfer.
- Shared persisted notice regression: existing actual service destinations 8/8, RFQ revision destinations 8/8, commercial complaint destinations 8/8, each with authentic prior handlers. Scoped TypeScript, ESLint, test syntax and diff whitespace checks passed. No schema change, no warehouse or purchase mutation beyond ordinary synthetic stock edits.

No live orders, stock, payment, provider or outside communications. The standalone fixture is not asserted to be in the broad launch runner.
