# Existing seller product-review roots, real replies and public author evidence

Actual ordinary local seller behavior exposed four defects: the seller review
queue included its own nonrating reply rows and counted only the newest 50
as its headline ratings despite 56 actual product roots; exact older owned
product/review reference parameters were ignored; actual legitimate supplier
reply persisted but displayed Anonymous in the public nested reply; and two
normal same explicit-key reply requests created duplicate 201 reply records.
Baseline4 passed on the actual local handlers and explicitly isolated
synthetic historical cardinality rows. A separate actual store review
remained a distinct rating rail.

## Corrected existing ordinary workflow

- `GET /api/supplier/reviews` still returns the recent newest-50 combined
  seller product/store list by default. Product rows are genuine root reviews
  only (not ratingless replies). Its existing `averageRating,totalReviews`
  are calculated from all actual own product roots, and
  `storeAverageRating,storeTotalReviews` from all existing store reviews
  separately, not the limited page. Add `listScope,displayedCount` and actual
  direct `replyCount` for a product root. Optional exact `productId` and
  `reviewId` find the actual older owned product root; store review identity
  remains its existing distinct kind without a product reply relation.
- A legitimate seller replies to their real product review using the existing
  `POST /api/products/{productId}/reviews` with
  `{replyToId,comment,images?}`. No separate invented store reply, seller
  response policy or new role route. Replies retain rating 0/nonverified;
  they are commentary, not negative or product rating evidence.
- Public dedicated product review, PDP preview and reply acknowledgement
  add `author:{role,displayName,companyName}` from the actual user's public
  profile (the supplier's real company name for its reply). Existing buyer
  fields remain compatible; missing name/profile stays unknown, never a
  constructed buyer or fake supplier.
- The existing reply route supports an **optional** explicit
  `Idempotency-Key` (16–100 alphanumeric/underscore/hyphen) for exact
  same-intent retries. New keyed reply 201; exact same actor/key/actual
  parent/content/media returns the same actual persisted reply 200 with
  `replayed:true`. Different intent with the same key is 409 with the
  actual earlier reply ID. One audit receipt stores the exact key/intent
  digest and reply reference inside the same transaction. No historical
  receipt is inferred and no content-based deduplication is performed.
  Deliberate different or unkeyed responses remain distinct.
- Existing catalog one-root-review and verified-delivered rules, public
  review content, historical marker and actual top-level rating aggregate
  are unchanged by replies. Store review replies remain unimplemented,
  not represented as product replies.

`scripts/qa/seller-review-reply-smoke.mjs` used actual local product/store
review, delivered order, and legitimate seller own-product reply handlers
over fresh disposable SQLite: current6/6, including exact older root/store
refs, public author identity, actual concurrent 201/200 same-key replay,
changed409 and deliberate distinct replies. Authentic previous-handler
history2 also passed: prior anonymous-projected supplier reply now reads
its actual public identity without changing original content; new key only
replays genuinely recorded new reply, not an old unkeyed comment.
Prior full product review archive11 and ordinary delivered review10, scoped
TypeScript/ESLint passed. No live marketplace reviews, external media/party
or real payment; the actual delivered fixture used a local synthetic manual
reference. Standalone ordinary workflow QA, no launch runner integration.
