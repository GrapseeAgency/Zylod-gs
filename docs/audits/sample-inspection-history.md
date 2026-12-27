# Existing sample and inspection history: optional exact references and stable paging

## Actual prior behavior

The existing buyer/supplier sample and buyer/admin inspection histories returned every row, ignoring explicit requested exact references and page limits. Actual disposable registries with 41 samples and 45 inspection requests confirmed this despite genuine original stored sample snapshot and inspection note evidence.

## Compatible list contract

The existing GET `/api/samples` and `/api/supplier/samples` routes accept optional exact `sampleId`, `productId`, `status`, `limit`, `page` or `cursor`. GET `/api/inspections` and `/api/admin/inspections` similarly accept exact `inspectionId`, `orderId`, `status`, and paging parameters. Explicit paging defaults to 30 and supports 1–100 records per page; top-level `pagination: { page, limit, total, totalPages, hasMore, nextCursor }` reports the actual filtered record count. No-option legacy lists remain complete, and the existing admin inspection status-only filter remains a complete filtered list.

The actual persisted `createdAt,id` order supplies stable continuation. Only the matching window is hydrated before projecting original sample purchase unit/variant, original address/value evidence, existing inspection order and report fields, and actual earlier audit-only note evidence. No missing historical fact is invented. Seller sample and admin inspection existing global `data.stats` continue to represent their actual whole registry, not just displayed rows or filters. New requests between pages do not displace or repeat older positions.

These routes are read-only, preserve existing role scopes and current lifecycle/status decisions, and add no service booking, provider, payment, policy or dispatch behavior.

## Executed evidence

Standalone `scripts/qa/service-request-history-smoke.mjs` ran real previous/current handlers and actual earlier local sample/inspection requests with synthetic historical volume.

- Prior **2/2**: sample buyer/supplier and inspection buyer/admin exact older reference/limit ignored, complete 41 and 45 rows returned.
- Current **9/9**: legacy complete data and actual full stats; precise older sample variant/25-piece pack/quantity/address and omitted-value/cancelled evidence; older actual inspection order, failed status, audit-only original request note and finding; exact linked filters and existing status behavior before page; tied timestamp stable numbered and cursor pages across all registries; all original IDs appear once; reads mutate nothing; deliberate later local sample/inspection filing preserves earlier cursor sequence and refresh shows actual new totals 42/46.
- Regression: actual sample lifecycle **10/10**, inspection lifecycle **12/12**, and exact service filing retry **8/8**, all two independent app processes; scoped TypeScript, ESLint, syntax and diff checks.

Only isolated synthetic local fixtures were used. No physical dispatch, real inspector booking, external report fetch, provider communication, production order or payment took place. This is standalone local smoke evidence, not new combined-runner coverage.
