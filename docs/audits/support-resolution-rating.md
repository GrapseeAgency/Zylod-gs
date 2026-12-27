# Whole-star buyer resolution rating

## Observed prior behavior

The existing buyer support resolution-rating UI offers a 1–5 whole-star selection after a ticket is resolved or closed. The prior actual writer accepted an ordinary open ticket and recorded a rating. A 3.5 request on a resolved ticket returned success but Prisma Int stored 3. A raw `3.00000000000000001` on a closed ticket also became 3 before the validation could see the submitted digits.

## Compatible correction

The existing `POST /api/support/tickets/:id/rate` validates an actual whole-star integer from 1 to 5, retaining the original unquoted numeric token for exact comparison. Genuine integer exponent notation and insignificant trailing zeroes remain valid. The current actual ticket must be resolved or closed at the time of the rating mutation, in the same transaction as the write. Other current states return 409 with the real status; invalid fractional/hidden precision returns 400. Existing eligible rating edits, comment normalization, success response shape and recorded ticket fields remain unchanged. An actual later reopen does not erase previous rating evidence; a later eligible edit still works. Earlier persisted ratings are read as recorded, never retrospectively rewritten.

No public product/store review, support notice, actor permission, settlement, payment, order or dispatch policy is changed.

## Executed evidence

Standalone `scripts/qa/support-resolution-rating-smoke.mjs` ran real previous/current routes against disposable loopback fixtures.

- Prior **3/3**: actual open rating write, ordinary fractional rating silently truncated from 3.5 to stored 3, and raw fractional amount accepted as integer.
- Current **8/8**: current open and meaningful fractional errors preserve actual records; actual resolved and closed whole-star selection and existing edits work; actual later reopen is ineligible without erasing old rating; later eligible re-resolution permits a new actual integer rating; genuine earlier handler open and rounded rating evidence remains unchanged on read; no public ratings, notices, messages or commerce records added by the ordinary support rating.
- Regression: exact checkout quantity **14/14**, including two real previous checkout receipts; support status decisions **8/8** on two independent local processes; scoped TypeScript, ESLint, script syntax and diff checks.

Only disposable local synthetic records were used. These are standalone local smoke results, not additional combined-runner integration.
