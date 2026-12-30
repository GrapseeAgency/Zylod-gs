# Exact explicit amounts when reporting a transfer

The buyer's manual evidence endpoint previously accepted both 7.25000000000000001 (silently stored 7.25) and 7.250000001 (stored with a sub-poisha tail) as transfer amounts. A reported transfer is not a field the system should round on the buyer's behalf.

New explicitly submitted numeric amounts in POST /api/orders/{id}/payment-submit are checked against their original JSON digits in the existing positive BDT hundredths domain, before selecting or modifying any pending record, audit, or buyer notification. An unsupported amount returns 400. Equivalent trailing zeros and exponent notation remain valid. Valid separate partial reports remain pending only; this route does not verify receipt or move money. The legacy omitted-amount behavior remains unchanged, and historical recorded amounts are not rewritten.

scripts/qa/payment-proof-amount-smoke.mjs verified the old two failure modes and six revised checks using only synthetic order/transfer references. No live transfer, approval, receipt verification, wallet settlement, or provider was used.
