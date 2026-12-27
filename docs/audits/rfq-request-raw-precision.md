# Exact buyer RFQ quantity and requested packaging

## Observed prior behavior

The existing RFQ request writers validate positive measurements on an established hundredth grid. However, unquoted numeric tokens were converted to JavaScript Number first. Meaningful submitted digits could disappear before that validation. Actual prior handlers accepted `1.23000000000000001` as 1.23 on a linked request, a legacy constituent item, a catalog basket line and a sourcing requirement. A submitted sourcing pack `25.00000000000000001` became 25.

## Compatible correction

The existing raw purchase-input reader retains actual RFQ header/item and basket/sourcing quantity tokens and exact sourcing pack size. Legacy exact quantity parsing uses that original input; its existing text, localized and derived single-line quantity behavior remains. Existing catalog/sourcing numeric schemas, positive two-decimal precision and representable constraints remain, with an additional comparison to the mathematical original token so meaningful digits cannot be discarded. No new size cap, deadline rule, target price rule or advisory inquiry semantics are imposed.

Invalid quantities or specified pack size return 400 before the request or its items are stored. Exact valid inputs with equivalent exponent notation or insignificant trailing zeros still work. A description-only inquiry retains absent quantity. Earlier persisted RFQs are read as their actually recorded historical terms, not retroactively changed or inferred.

## Executed evidence

Standalone `scripts/qa/rfq-request-raw-precision-smoke.mjs` ran previous/current actual handlers on disposable loopback SQLite fixtures.

- Prior **3/3**: actual linked/header and derived legacy item, catalog basket, and sourcing quantity/pack value were rounded from the submitted raw terms.
- Current **8/8**: those unsupported raw tokens are rejected without any request/item/quote/audit/notice/stock/order/payment changes. Genuine exact legacy header/item and catalog/sourcing quantities, 25-piece pack, separate real SKU identities, advisory target price and no-quantity inquiry remain valid. Authentic previous-handler recorded historical values remain visible and unchanged on current read.
- Regression: prior RFQ request precision and localization **9/9**; orderable negotiated price and authentic historical award **9/9**; ordinary catalog basket quote/award/exact conversion **13/13**. Scoped TypeScript, ESLint, script syntax and diff checks passed.

Only disposable local fixtures were used. No new live order, payment or external communication was performed. These are standalone local smoke results; no combined-runner addition is claimed.
