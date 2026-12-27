# Existing nonbinding delivery-reschedule request: real calendar and single pending

The ordinary existing `POST /api/orders/[id]/reschedule` accepted a future
February 30 and silently stored a normalized March timestamp, while the
original audit contained the impossible submitted date. Its existing
one-pending check preceded the creation transaction. Two normal same-intent
browser requests on two actual app processes first returned 201/409, then on
another actual local mixed-supplier order returned **201/201**, creating two
pending requests, two audits and four durable supplier notices instead of
one request and two notices. No actual order schedule/dispatch had changed.
These pre-change baseline observations were reproduced on disposable local
data only.

The existing buyer request rail now:
- Validates a real Gregorian calendar day (including month lengths/leap
  years), never Date rollover. Existing server-local future-day cutoff and
  timestamp representation stay unchanged; no new timezone, carrier or
  delivery-window policy.
- Atomically checks existing buyer order, final shipment guard and the
  existing one-pending rule, then commits one pending request, one actual
  creation audit and the existing durable notice per original supplier user.
  No external message or actual dispatch/date change is performed.
- Fresh response remains 201. The existing duplicate-pending 409 is retained
  with the actual `existingRequestId`, `sameIntent` (true only if one
  recorded pending request has the same original audited calendar input,
  window and note), `multiplePending`, and the recorded request. A
  historical multiple-pending state is not deleted or guessed as equivalent.
- POST acknowledgment and existing GET history retain the actual timestamp,
  status and stored note, plus `requestedCalendarDate`,
  `submittedCalendarInput`, `calendarDateEvidence` and
  `confirmationStatus`. A unique actual creation audit proves the input.
  Valid input is `recorded`; actual older invalid input is
  `invalid_historical` with its original text and null valid calendar date;
  missing/ambiguous audit is `legacy_unknown`. A pending request is explicitly
  `not_confirmed`. No original historical rows or dates are rewritten.
- The response and durable notice describe the request as pending and not a
  confirmed delivery schedule. There is no existing implemented seller/carrier
  acceptance/application workflow for these order-level requests. Any actual
  schedule modification, multi-supplier decision, or seller response policy
  requires separate owner-defined rules; this slice does not invent one.

`scripts/qa/order-reschedule-request-smoke.mjs` ran the real handlers over
loopback on a freshly marked disposable SQLite database with two independent
application processes. Baseline3 passed, including the actual 201/201 duplicate
attempt. Current7 passed: impossible input, one actual request/audit/notices
under parallel normal requests, exact/different pending retries, buyer/admin
original date, valid future day, actual completely delivered shipment guard,
and existing today cutoff; original order/stock/payment/address state unchanged
by the requests. Historical3 using a genuine previous app handler plus
current reads proved actual invalid old input and an honestly unknown
no-audit historic row, and no guessed exact retry. Synthetic manual payment
reference required for the actual delivered fixture remained strictly local;
no third party or real payment/refund was contacted. Scoped TypeScript and
ESLint passed. Standalone ordinary workflow smoke, not a general launch-runner
integration assertion.
