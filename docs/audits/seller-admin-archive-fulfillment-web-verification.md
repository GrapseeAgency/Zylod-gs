# Complete supplier return/shipment and admin review archives

The existing supplier Returns queue and admin review queue now search the
complete role-scoped archive before pagination. Cursor continuation is
unique and accessible, supplier receipt updates read the exact saved row
without resetting to page one, and admin status counts cover the complete
queue independently of the search. Seller shipment management searches real
order/shipment/tracking refs and visible buyer name, and preserves original
individual purchasing bases instead of aggregating unlike units.

Selected shipment actions explicitly send its actual suborder ID. The
unsupported legacy seller cancellation page now explains that it cannot
cancel or issue a refund and directs to supported review/support. The old
fulfillment shortcut is the canonical per-shipment detail, not a courier
booking or a parent-wide status mutation.

Verified with real styled Chromium components and actual local API handlers,
copied disposable SQLite fixtures, cookie-authorized synthetic roles, blocked
outside-network requests, and exact scoped TypeScript / component/adapter
bundle checks:

- Supplier return queue: all 61 own archived requests reached by keyboard
  continuation (30, 60, 61), unique IDs and exact old return ID search. The
  scale fixture has many newer raw return lines; UI displays only the
  supplier's own actual lines. Original approved 25-piece historical return
  became reachable through real search and its actual receipt recorded explicit
  Bengali zero resellable. Same exact old row remained visible with saved
  measurement evidence, stock unchanged. Buyer and seller complete histories
  passed 320/360/768/1440 width checks.
- Admin review queue: all 214 records reached, unique; actual exact older
  pending reference found after 200+ newer requests. The global 211 pending
  count remained visible when filtering to one request. Existing real
  approve action recorded that synthetic decision; switching status displayed
  the actual approved row. The four widths reflowed. No refund was recorded
  and no money or order/payment/wallet record changed.
- Supplier shipment archive: complete 106 pending shipment records in
  unique 30/60/90/106 pages. Exact old parent order number and shipment ID
  found a genuine older paid order. Actual literal buyer-company search
  showed complete own 106-match scope. Details showed individual original
  25-piece, 50-piece and kg bases, no combined mixed-unit count. Four widths
  reflowed.
- For selected-shipment verification only, a copied genuine synthetic paid
  order was split into two own shipments in the disposable fixture while
  conserving original item quantities, goods subtotal and order charge.
  Actual selected-row Accept handler received that shipment ID and confirmed
  only it; sibling remained pending. The old cancellation link presented
  explicit unavailable/support review with zero cancellation PATCHes. The
  old fulfillment link opened canonical selected-shipment view; recording
  packed sent exactly that shipment ID, leaving sibling pending. No courier
  booking, refund, payment or wallet mutation. Unavailable review reflowed
  at all four widths.
- Each final independent browser phase exited zero. Initial QA surfaced a
  duplicate Load More placement inside seller cards; fixed it to one after
  the whole archive, then reran. Later fixture expectations were corrected
  to await actual refreshed admin status and not assume multiple own lines
  in the scale fixture. No fixture or credentials are committed.

This is isolated local component + actual handler evidence, not production
fulfillment/cancellation, physical delivery, external bank/courier, physical
device/cross-browser or full-language certification.
