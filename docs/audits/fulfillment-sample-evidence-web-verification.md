# Canonical admin fulfillment and optional sample declaration web evidence

## Admin fulfillment view

The existing admin order operations list now distinguishes the overall
canonical fulfillment state of a parent order from a filter matching any
individual shipment. The return review queue displays the actual order's
canonical fulfillment separately from return/payment states. Analytics
shows all eight canonical parent states, including returned and partial
mixed shipments, rather than the historical four-state approximation; the
recent list shows fulfillment and payment separately. Recorded money is
displayed as exact BDT.

Actual styled Chromium components and real local admin handler routes on a
copied synthetic SQLite fixture:

- A genuine mixed returned + delivered order appeared as partial (mixed
  shipments), while the genuine all-returned order appeared as returned.
  Selecting the Delivered shipment filter found the mixed order without
  mislabeling the parent as delivered; Returned shipment filter included
  both actual parents.
- Both actual return review rows displayed the respective canonical
  fulfillment independent from their approved return status. Analytics
  counted one partial, one returned, and zero entirely delivered parents;
  recent orders showed the same statuses and separate payment records.
- All three role views reflowed at 320, 360, 768, 1440 CSS pixels; no
  order, shipment, payment, refund, wallet, product, variant or cart row was
  changed. No review/refund/fulfillment action submitted.

## Optional sample declaration

Supplier shipment dialog now leaves declared value empty by default. Blank
intentionally omits the optional value field; explicit valid zero is a
positive declaration of zero, not an inference from a default. Buyer and
supplier history use the actual recorded declaration evidence. Ambiguous
historic stored values are marked as legacy, not rewritten or treated as
free sample/payment.

- Copied real local synthetic sample lifecycle fixture contained five
  delivered histories: prior legacy zero and positive, explicit zero,
  explicit positive and omitted zero. Both role views preserved actual
  evidence: omitted showed no declaration, explicit zero showed BDT0.00,
  explicit positive showed its real amount, and ambiguous old rows showed
  legacy recorded values without claiming an explicit declaration.
- Created two local synthetic sample requests through the real sample API.
  Seller omitted value on first, real PATCH body contained only action
  ship and persisted omitted evidence. Buyer reloaded and confirmed local
  receipt. Next request rejected invalid 0.001; explicit Bengali zero
  yielded real PATCH with samplePrice:0 and actual explicit evidence.
- Two role histories reflowed at all four widths. No order, shipment,
  payment, refund, wallet, stock, variant or cart mutation resulted.

Both final independent browser phases exited zero, scoped TypeScript and
actual component/handler bundles passed. Network was constrained to local
loopback. This is not production, a real insured value declaration/payment,
physical shipment, external courier, physical-device/cross-browser or full
translation signoff.
