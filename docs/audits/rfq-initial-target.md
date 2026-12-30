# Exact nonbinding price targets on new quote requests

The single RFQ form labels its optional target as BDT per requested purchasing unit, requires a positive amount, and exposes a 0.01 step. Before this change a raw amount of 12.34000000000000001 was filed as 12.34, and a negative line target could appear on the same buyer request.

New requests apply the existing positive hundredths parser to explicitly supplied top-level and item targets before any write. Exact Bengali and Latin decimals, sensible digit grouping, equivalent numeric exponents and trailing zeros are supported. Omitted/null targets remain absent. These are the buyer's nonbinding sourcing targets, never a supplier quote, agreed price, award or order total.

Receipt replay remains ahead of new-write validation. An existing keyed request can recover its original stored off-grid target without rewriting it. The standalone scripts/qa/rfq-initial-target-smoke.mjs exercises the original API, the revised API, and an optional secondary old-handler URL: invalid sub-cent and negative targets, exact Bengali and exponent cases, absent targets and authentic prior-receipt recovery.
