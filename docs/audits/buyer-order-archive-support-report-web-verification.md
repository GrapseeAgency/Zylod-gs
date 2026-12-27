# Complete buyer order history and related order selection

Main buyer Orders and the buyer profile order tab now query actual complete
history before pagination (30 and 20 rows per page, respectively), retaining
canonical shipment-derived status filters and server search. The support and
report forms previously read actual snake_case order rows using camelCase
fields; those selectors now share an accessible picker for actual buyer-owned
orders (10 per page). A selected order remains attached while searching another
reference; a deep-linked older reference is verified by actual exact ID before
submission. Monetary amounts displayed from actual order records are BDT,
independent of browsing currency. Compact delivery labels explicitly
distinguish recorded historical snapshot from unverified current address.

Verified with actual styled Chromium UI, actual local handlers including the
independently verified candidate buyer order pagination contract, copied
synthetic SQLite buyer fixture and cookie-only authenticated buyer session.
Every outside-loopback network request was blocked.

- Main Orders: all 38 actual saved synthetic orders reached by keyboard
  30 + 8 continuation, unique IDs. Old order number and exact older ID found
  its genuine original recorded delivery snapshot and BDT amount even with
  USD browsing. Returned filter matched the actual server count.
- Profile's order tab: all 38 reached by 20 + 18 continuation, unique IDs,
  old order reference resolved from full archive.
- Support related-order picker: loaded 10, 20, 30, 38 actual rows. Selected the
  genuine older order; subsequent search for a different order retained the
  exact pinned original choice. Local synthetic support ticket POST201 saved
  precisely that relatedOrderId and navigated actual ticket detail.
- Report form: deep-linked same genuine older order verified by exact orderId
  read, despite not being on first ten. Search for another order preserved
  that attachment. Local synthetic report POST201 saved exact old related
  order ID. No actual report, support communication or provider action.
- All four settled screens reflowed at 320, 360, 768 and 1440 CSS pixels
  without horizontal document overflow. Scoped TypeScript and actual
  component/API adapter bundles passed. Final browser run exited zero.
- The existing profile credits GET intentionally initializes an empty wallet
  for a buyer without one. The disposable fixture acquired exactly one
  zero-BDT wallet, no financial transaction. All other order, shipment,
  item, payment, refund, wallet transaction, stock, variant and cart rows
  stayed unchanged. The two intentional support/report records were local
  synthetic only.

Compatibility: before the backend activates requested limit/paging, the UI
accepts and displays the entire matching legacy response, deliberately not
truncating older order choices. Backend release follows this companion.
No native changes. This is isolated local web + actual handler behavior,
not deployed, physical device, cross-browser, full translation, support
response or real financial activity.
