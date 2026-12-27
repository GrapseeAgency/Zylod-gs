# Existing buyer review evidence: actual delivered goods and one real review

## Reproduced ordinary behavior

All calls used actual local handlers, real disposable buyer/supplier roles
and explicitly isolated synthetic products/orders/reviews, never a live or
public review. A legitimate paid/fulfilled mixed order had one delivered
shipment and one still shipped. Previous order feedback created verified
purchase reviews for both products. Repeating the same ordinary feedback
returned a new synthetic `FB-...` ID and another audit while creating no
new review. The generic catalog review endpoint also marked an actual
still-pending product verified, unlike the existing product-specific
delivered-purchase policy.

Two normal tabs using the generic and product-specific review entry points
returned 201/201 and created two top-level reviews for the same buyer/product.
A separate actual product with genuine top-level 5 and 3 reviews plus one
real nonrating reply was reported as three reviews with 2.7 average when
the generic route updated the aggregate. Baseline4 passed and the
concurrent 201/201 duplicate was observed.

## Corrected existing contract

- All existing ordinary root-review entry points share the same actual
  delivered-shipment evidence: verified only when the reviewer has a real
  delivered order line of that product. A general catalog opinion without
  delivery remains allowed and nonverified under the existing rules.
- One root review per buyer/product is checked inside the same transaction
  as creation and the actual top-level-only product rating/count. Existing
  threaded replies are still commentary, not a zero-star review. Historical
  rows, prior recorded flags/content and replies are not deleted or rewritten.
- Existing `POST /api/orders/[id]/feedback` defaults to the actual
  delivered products in the selected order. Explicit `productIds` including
  unreceived or unavailable products is refused (422), rather than silently
  reviewing different goods. An order with no delivered products returns
  a truthful 409. A partly delivered order can record its delivered product
  review; remaining products are explicitly listed as unavailable and not
  reviewed until an actual later delivery.
- The existing 200 feedback acknowledgement includes the real persisted
  `feedbackRecordId` (also `id`), actual `createdReviews` and
  `existingReviews` with review IDs/product IDs/rating/verified flag/time,
  `eligibleProductIds`, `unavailableProductIds` and existing actual
  submitted values. One actual audit stores the receipt. An exact same
  effective selection/input retry returns the original recorded receipt and
  `replayed:true` with no new reviews or audit. Newly delivered products
  remain a different effective selection and can get their own first review;
  earlier ones are retained. Different already-reviewed content returns a
  truthful 409 with actual existing review IDs, never a fake new success.
- Existing historical feedback audits without recorded receipts or earlier
  incorrectly stamped historical review flags remain unchanged, not replayed
  as new evidence. The corrected rule applies to actual new writes.

## Verification

`scripts/qa/delivered-review-evidence-smoke.mjs`: corrected actual ordinary
10/10, including explicit rejection, real mixed delivery and later delivery,
exact/different receipt repeat, genuine pending/nonpurchase/received catalog
reviews, concurrent cross-route one review, actual top-level count/average,
and unchanged commercial state. Baseline4 recorded the previous behavior
(optionally `QA_EXPECT_OLD_REVIEW_EVIDENCE=1`).

`scripts/qa/delivered-review-history-smoke.mjs`: authentic previous handler
with current reads, 3/3, earlier roots/audits/flags/ratings unchanged even
after actual later delivery; no inferred prior receipt.

`scripts/qa/delivered-review-concurrency-smoke.mjs`: 3/3, two independent
actual order-feedback requests returned 200 fresh/200 replay, one audit and
one actual verified review of each delivered product; cross-order/catalog
race returned 200/409 with one actual root review; changed prior intent refused.
Scoped TypeScript and ESLint passed. The ordinary local paid-delivery fixture
used synthetic manual references only, no external payment or refund and no
live marketplace review. These are standalone ordinary workflow smoke tests,
not an integrated general launch-runner claim.
