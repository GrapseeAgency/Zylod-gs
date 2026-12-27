# Exact existing in-app support reply recovery

## Actual prior behavior

The existing buyer/seller ticket and administrative responder rails accepted an optional retry header but ignored it. Two ordinary same-intent submissions produced duplicate real message rows; repeated administrative replies also produced duplicate existing in-app notices. A delayed repeat after real local resolution created another reply and reopened the resolved thread. Seller own replies did not advance their thread activity timestamp despite actual newer messages.

## Compatible behavior

Existing buyer `POST /api/support/tickets/:id/messages` and seller `POST /api/supplier/support/:id` accept an optional `Idempotency-Key` (16–100 ASCII letters, digits, underscores or hyphens). A keyed fresh reply returns HTTP 201; exact retry returns HTTP 200 and the same actual message, never another row, notice or status change. The key binds the actual normalized message and, on the existing buyer rail, the actual attachment representation, specific ticket, filer and rail.

Existing data stays the real message row. Additive `ticketState: { status, updatedAt, resolvedAt? }` reports the current stored thread state. Keyed replies also return `replayed` and `replyReceipt: { id, ticketId, status, createdAt }` for the immutable actual original post-reply decision. A later resolution stays resolved on replay, even when the original receipt says in_progress. Reusing a key for different content returns 409 and the existing message ID; a transient busy response tells the caller to recover the same request. Deliberately new-key or unkeyed messages remain distinct.

Message creation, existing actual state transition/assignment, thread activity timestamp, keyed audit and existing admin-to-filer system notice commit together. The actual message body/attachment is not duplicated in receipt metadata. Only a committed notice is broadcast on the established in-app rail. Existing buyer and seller own-reply and responder reopen/status policy is unchanged, except seller own replies now record actual conversation activity, as buyer replies already did. No new support communication, status or SLA policy is introduced.

## Executed evidence

Standalone `scripts/qa/support-reply-retry-smoke.mjs` ran actual prior/current handlers on two independent disposable loopback API processes.

- Prior **4/4**: duplicate buyer and seller message IDs, stale seller own conversation activity timestamp, duplicate administrative replies and actual notices, and terminal-state delayed retry reopening both resolved threads.
- Current **8/8**: actual 201/200 on normal participant/admin pairs, immutable exact receipts and actual activity timestamp, one existing durable notice each, exact terminal replay retaining the actual resolved state with no extra notice/audit/timestamp, changed intent 409, intentional separate new/unkeyed replies, complete actual conversation/list IDs, sender, timestamps and counts with original linked order and unchanged commerce.
- Existing support filing retry **6/6** and history/archive **8/8** regression. Scoped TypeScript, ESLint, syntax and diff checks passed.

No live support contacts, external messages, production orders or funds were involved. These are standalone local smoke results, not a new combined-runner addition.
