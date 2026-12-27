# Exact purchase quantities on new single/inquiry RFQs

New `POST /api/rfq` requests must not silently change a requested measurement. Both the top-level quantity and every supplied item's quantity must be positive and losslessly representable in hundredths of the declared purchase unit. A request for 1.235 kg is **not** a request for 1.24 kg. The API returns 400 and creates no request if the supplied quantity would require rounding. This applies to new input only; historical RFQs, quotations, prices and orders are not rewritten. Existing explicit basket rules are unchanged.

JSON numbers and exact decimal strings work, including a leading decimal point, insignificant trailing zeroes, and exact decimal exponents. Ordinary Latin/Bengali digits and correctly grouped decimal strings are accepted. For example, `"1.2500"` is 1.25, `".50"` is 0.50, and `"2.5e-1"` is 0.25. Keep entered text until validation; converting an over-precise string to binary Float first can hide nonzero digits. There is no new commercial maximum, only the existing two-decimal purchasing grid and a lossless representability check. A description-only inquiry still has null quantity; one explicit request line may still supply its own quantity.

An unparseable ordinary quoting deadline returns 400 rather than a database error. The existing date-only/instant interpretation, submission cutoff and award rules are unchanged; no end-of-day timezone or offer-expiry policy was added.

`node scripts/qa/rfq-request-precision-smoke.mjs` is an isolated, standalone loopback fixture, not part of the general launch runner.
