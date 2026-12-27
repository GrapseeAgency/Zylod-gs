# Existing support conversation history: bounded chronological windows

## Actual prior behavior

The ordinary buyer ticket detail, buyer existing message-list route and seller ticket detail returned every historical message at once regardless of an explicit requested limit. In actual disposable conversations with 47 buyer messages and 55 seller messages, the explicit limit did not provide a bounded view or older continuation.

## Compatible contract

Existing GET routes `/api/support/tickets/:id`, `/api/support/tickets/:id/messages`, and `/api/supplier/support/:id` retain their complete chronological no-option response, with stable tie ordering by actual message ID. Existing buyer/admin and seller/admin detail scopes, and the buyer message-list route's existing caller scope, remain unchanged.

Callers can explicitly request `limit` (1–100, default size 40 on opt-in) and `page` or `cursor`. The first page selects the actual newest messages, returned chronologically inside that page. Top-level `pagination: { page, limit, total, totalPages, hasMore, nextCursor }` describes the actual full stored conversation; detail additionally returns `data.messageCount`. Pass the older `nextCursor` with the same limit to retrieve progressively older chronological windows, which a client can prepend. The current ticket state and existing identity/context projection are still read with each detail response. The cursor resolves a real stored position; a new incoming reply between pages does not shift older records away.

No message, sender, timestamp, notification, status, permission, SLA or external communication behavior is added by the read path.

## Executed evidence

Standalone `scripts/qa/support-message-history-smoke.mjs` used actual local handlers, real original filed/replied threads and disposable historical volume with tied timestamps.

- Prior **2/2**: explicit limit ignored in both ordinary registries (47 and 55 actual stored messages).
- Current **7/7**: complete legacy chronology preserved; latest ten and whole actual counts; actual admin filer/order/state and numbered page; same window in buyer detail and its existing separate message route; every older actual message ID appears precisely once with original stored timestamps; all archive/detail reads preserve records; real newer ordinary reply arrives between pages without displacing or repeating older messages and refresh shows actual new count/activity/state.
- Regression: actual status receipt **8/8**, reply receipt **8/8** and support ticket archive **8/8**, with scoped TypeScript, ESLint, syntax and diff checks passed.

Only synthetic disposable local records were used. No live support contact, production order, real payment or external communication. This standalone evidence does not add combined-runner coverage.
