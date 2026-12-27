# Existing admin return review history at scale

An actual disposable ordinary buyer purchase was locally paid via a synthetic
manual reference, delivered, and filed for a one-bundle return (25 pieces per
purchased bundle). The return remained pending. The fixture explicitly seeded
210 separate newer pending historical review rows plus three rejected rows; the
cardinality records do not represent actual purchases, deposits or payments.

The previous admin list counted 211 pending reviews and 214 overall, yet the
actual older request was absent from both default 100 and maximum 200-row
queues. A query by its exact return reference was ignored. No continuation
or exact lookup reached the genuine pending claim. Both baseline assertions
passed using the original handler.

The existing `GET /api/admin/returns` retains validated `status` and `take`
(1–200; default 100), `data.returns`, `data.counts` and `data.dataNotes`.
It adds `q` (actual return ID/number, original order ID/number, literal
case-insensitive actual returned-line reason), exact `orderId`, numbered
`page` and stable `cursor`. Top-level
`pagination={page,limit,total,totalPages,hasMore,nextCursor}` describes the
matching selection; the existing global status counts are unchanged even
when the search/status selection narrows. Only the existing page's associated
records are hydrated, with original purchase basis, existing evidence, actual
receipt measurements and the current monetary ledger exactly as before.
No receipt, approval, refund or funding policy was introduced or changed.

`scripts/qa/admin-return-history-smoke.mjs` uses the actual handlers on a
fresh explicitly isolated SQLite database over loopback. The pre-change
handler optionally runs with `QA_EXPECT_OLD_ADMIN_RETURN_CAP=1`. The corrected
handler passed seven assertions: default/maximum windows, actual older claim
continuation, exact reference/reason/order lookup with original purchase
terms, deterministic numbered/keyset paging, insertion ahead of the anchor,
empty/not-matching status and global counts, and actual review of the older
pending claim with no deposit, refund, payment, stock or physical receipt
write. The existing approval endpoint (unchanged) was used once to verify that
the historical request moves from pending to approved using its actual
original order line. No outside party or payment/provider was contacted.

Scoped TypeScript, ESLint, buyer/seller return history (11 cases) and
receipt measurements (8) also passed. This is a standalone ordinary
workflow smoke, not a general launch-runner integration assertion.
