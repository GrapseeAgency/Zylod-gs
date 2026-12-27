# Compact buyer order history honors original recorded shipping address

The actual compact `GET /api/orders/my-orders` endpoint used by the buyer
order history/profile fetched the current mutable address book relation.
The existing order-detail endpoint already honored the immutable recorded
shipping address. A normal buyer created an ordinary disposable local order,
then edited and deleted the address book entry through actual existing
address handlers. The old compact list first displayed the newly edited
unrelated warehouse address and then null, while actual order detail retained
the original recorded shipment address in both cases. This reproduced both
prior inconsistencies without changing the order snapshot.

The compact list now reads the actual recorded order snapshot first.
Its existing `shipping_address` label/address_line1/city fields remain.
Add `from_snapshot` within a displayed address and the row-level
`shipping_address_evidence`:
- `order_snapshot`: original recorded address fields.
- `live_unverified`: a legacy no-snapshot order still references a current
  address book row; not evidence of its original delivery destination.
- `not_recorded`: no usable recorded address and no available legacy live
  relation; the address remains null rather than inferred.

No original snapshot is rewritten, no delivery/dispatch is promised, and no
address, permission, order, financial or inventory write is added.
Existing order filters, limit behavior and response shape are otherwise
unchanged in this slice; explicit buyer-history paging is coordinated separately
with the profile and order-selection consumers.

`scripts/qa/buyer-order-address-smoke.mjs` uses the real ordinary handlers
over loopback and a fresh marked disposable SQLite database. Corrected 3/3
assertions prove original identity across actual address updates/deletion,
explicit legacy live-unverified/unknown evidence, unchanged immutable order
and financial snapshots, and no new payment/refund action. The earlier actual
baseline reproduced the two disappearing/misleading address cases.
Scoped TypeScript and ESLint passed. Standalone ordinary QA, not a claim of
general launch-runner integration.
