# Existing return processing after later procurement activity

## Reproduced on the pre-change handlers

An isolated SQLite fixture used ordinary buyer/supplier/admin flows to create
an actual two-bundle purchase (25 pieces per bundle), record a synthetic manual
bank reference locally, confirm delivery, file a one-bundle return, and approve
the request. No outside payment, provider, customer or supplier was contacted.
The fixture then explicitly seeded **60 separate historical rejected return
records and 1,080 unrelated newer order lines** belonging to that supplier.
Those cardinality records are not actual purchases or captures.

The older approved request remained on its actual detail endpoint (200), yet it
was completely absent from the seller's default list and approved-reference
lookup. The supplier's receipt confirmation for the actual approved old line
returned 404. The buyer's list returned only the newest 50 with no continuation.
All three baseline assertions passed.

## Corrected existing contracts

- Seller receipt confirmation looks up the exact return request's original
  order-item references within its existing supplier/order context, rather
  than the supplier's globally newest 1,000 order lines. Receipt approval,
  precise original purchase basis, inspected resellable quantity, stock grid,
  duplicate receipt and shipment-return transitions stay unchanged.
- Both `GET /api/returns` and `GET /api/seller/returns` keep their existing
  `data` rows and the initial 50-row newest-first response. Add optional
  `status=pending|approved|rejected|refunded|all`, exact `orderId`, `q`,
  `page`, `limit` (maximum 100) and `cursor`.
- `q` matches the actual return ID/number or original order ID/number, plus
  literal case-insensitive returned-line reason. Seller query and hydration
  use the supplier's actual lines in the requested order. No unrelated global
  product/newest-order cap applies.
- Add `pagination={page,limit,total,totalPages,hasMore,nextCursor}`. The
  cursor anchors to the same existing selection and filter combination under
  stable `createdAt DESC,id DESC` ordering. Newer rows inserted ahead of that
  position do not displace older rows from continued browsing. Clearing/changing
  a filter starts a new page. Empty results have total zero and a null cursor.
- Seller `meta.count` and `meta.sellerShareTotal` remain the current response
  page count and existing prorated item value; `meta.scope:"page"` makes
  that explicit. They are not all-history totals and do not change refund or
  payment policy. Exact original purchase basis and receipt measurements are
  still exposed (or genuine unknown for prior missing evidence).

## Ordinary disposable proof

`scripts/qa/return-history-scale-smoke.mjs` uses the actual Next request
handlers over loopback and a fresh explicitly marked SQLite database. The
pre-change server can be run with `QA_EXPECT_OLD_RETURN_CAP=1` to reproduce
the baseline. The corrected server passed 11/11 assertions covering both
default queues, exact older references, reason/legacy order filter, consistent
numbered and cursor pages, an insertion ahead of continuation, full history
navigation, truthful empty results, no read-side inventory/financial changes,
actual historical one-bundle receipt, and the existing duplicate/partial
shipment behavior. The original order and inventory are not altered to
manufacture the old missing-return defect.

Scoped TypeScript and ESLint pass. This is a standalone ordinary workflow
smoke, not a claim about integration or a completed run of the general launch
suite.
