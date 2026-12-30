# Cart filing identity

A newly accepted bulk-cart line reports the actual cartItemId returned by the database for the insert or merge. A rejected line has no cartItemId. It identifies the row at filing time, not a promise the row still exists. Replaying a stored receipt returns its original contents; older receipts do not grow an ID even if a matching cart line currently exists.

Verified with disposable SQLite and actual HTTP handlers in scripts/qa/bulk-cart-line-id-smoke.mjs: pre-change receipt replay; mixed merged, newly created and refused lines; original receipt following deletion and recreation with a distinct ID. No order or payment was created. Scoped TypeScript and lint passed.
