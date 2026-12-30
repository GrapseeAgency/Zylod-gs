# Exact stock watch enrollment and historical notice evidence

The ordinary buyer POST could create two active watches for one simultaneous pair of requests. On 72d0800 the result varied by scheduling: one test accepted only one request; a second accepted both. A historical removed-variant watch (null variant ID with its retained option label) also blocked a different new listing watch with a false already-active 409.

The stock check, exact active-watch match and new enrollment now run in one database transaction. An existing removed option is not silently substituted for the listing. New restock completions store the exact in-app notification ID in the same transaction as the status; preexisting statuses and timestamps with no receipt remain explicitly unknown. A stored in-app record does not establish device or email delivery.

Six local HTTP acceptance checks in `scripts/qa/stock-watch-enrollment-smoke.mjs` cover concurrent creation/one activation, exact notice identity across list and detail, historical non-attribution, removed-option distinction and no order or payment. A copied prior schema with a synthetic old notified option retained its status, time and label after the nullable column was added. No live records or external notifications used.
