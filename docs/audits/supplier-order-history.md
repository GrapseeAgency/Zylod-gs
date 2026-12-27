# Existing seller fulfillment archive and exact original-unit quantities

## Actual previously inaccessible shipment

The disposable loopback fixture placed a real ordinary buyer order containing
2 original 25-piece bundles, 3 original 50-piece bundles, 0.1 kg and 0.2 kg.
The payment reference was a synthetic manual record confirmed strictly locally.
The original shipment remained genuinely pending. The fixture then explicitly
seeded 105 separate newer same-status historical shipment rows; these are not
external purchases, payment captures or stock allocations.

The previous seller queue returned only 100 rows, ignored the exact original
order reference, and had no continuation; its actual older paid pending
shipment remained present via detail but was absent from the queue.
The same actual mixed shipment returned legacy `moqPackCount=5.3`, adding
incompatible bundle sizes and kilograms. Both baseline assertions passed.

## Existing supplier list contract, additive changes only

`GET /api/supplier/orders` preserves the existing caller/supplier selection
(including the existing admin supplierId lens), normalized real shipment status,
initial 100 rows, parent order ID and exact line read contract. It adds:
- `q`: exact parent order ID/number, shipment ID or recorded tracking number,
  plus literal already displayed buyer full/company name. No new contact
  fields, order eligibility or supplier policy.
- Exact `orderId`, `page`, `limit` (up to 100), `cursor`. Stable
  `createdAt DESC,id DESC` on actual matching shipment rows before loading
  the order lines. Newer insertions ahead of the continuation do not displace
  older matches.
- Top-level `pagination={page,limit,total,totalPages,hasMore,nextCursor}`.
  The existing `orders` array, actual shipment status and price remain.
- `purchaseQuantitySummary={lineCount,unaggregatedLineCount,groups}` per
  shipment. Each group is `{unit,baseUnit,bundleSize,quantity,lineCount}`.
  The quantity is an exact canonical **decimal string**, summed as integer
  hundredths only across the identical recorded purchase basis. There is
  never a conversion between different units or bundle sizes. The example
  yields 2 (25-piece bundle), 3 (50-piece bundle), 0.3 (kg; two lines), not
  5.3 generic units. Missing historical basis or unsupported stored precision
  remains explicitly unaggregated; actual individual lines are still visible.
  The old numeric `moqPackCount` is unchanged for existing clients only, and
  is not a meaningful mixed-unit total. UI should use exact individual
  purchase basis or compatible groups.

## Verification

`scripts/qa/supplier-order-history-smoke.mjs` on the actual handlers,
fresh isolated SQLite and loopback passed **10/10**: original default and
status filter, actual older parent/shipment/reference and existing name search,
mixed bundle/weighted groups, genuine unknown legacy basis, continuation,
equal timestamp sorting, an insertion ahead of the anchor, honest empty search,
ordinary actual seller confirm/pack/ship with recorded tracking and the existing
admin supplier lens. Read and fulfillment status actions did not change the
original purchased price, stock, purchase financial snapshot or monetary ledger.
The pre-change handler may be run with `QA_EXPECT_OLD_SUPPLIER_ORDER_CAP=1`
to reproduce both baseline assertions.

Scoped TypeScript and ESLint passed. Prior actual original purchase basis
(7 cases, including ordinary direct, multi-supplier and negotiated baskets) and
historical return processing (11 cases) also passed. This is a standalone
ordinary workflow smoke, not a general launch-runner integration assertion.
