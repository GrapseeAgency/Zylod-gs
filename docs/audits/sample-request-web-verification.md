# Sample requests: recorded item, address and declaration web verification

The existing buyer PDP sample dialog, buyer sample history and seller sample
queue now distinguish requested sample goods from a completed purchase or
service. Exact quantities stay as typed, actual selected variant and bundle
basis are recorded, and listing-level requests explicitly leave the option to
supplier coordination. Original request snapshots, stored addresses, declared
value and legacy unknown evidence are not reconstructed from the current
catalog.

Verified with actual styled Chromium components and actual sample API route
handlers using a copied local synthetic SQLite fixture with cookie-authenticated
buyer and seller. All non-loopback fetches were blocked.

- Existing old requested variant BLUE and 25-piece pack evidence stayed
  visible despite the current listing having a different label and 50-piece
  pack. An existing delivered request showed the original requested address
  and actual ৳12.50 declaration, explicitly not payment. A listing-level
  request showed supplier option coordination, not an invented variant.
- Buyer cancelled a prior disposable active request (HTTP 200). Actual PDP
  selected the real current variant, preserved invalid Bengali ১.২৩৪ locally
  and blocked submission, then accepted exact ১.২৫ for a new 50-piece-bundle
  sample. The real POST returned 201 with that selected variant ID and
  quantity 1.25; buyer/seller reloaded the same saved request facts.
- Seller shipment dialog rejected declared value 0.001 without a write,
  accepted explicit Bengali ০ after the shared zero-parser correction
  (5e3b97c), and recorded declared value ৳0.00, not a payment or free-good
  guarantee. Buyer reloaded that record and confirmed actual local delivery
  (HTTP 200).
- Buyer and seller history each reflowed at 320, 360, 768 and 1440 CSS pixels:
  no horizontal document overflow in the tested settled states.
- Complete order, shipment, order-item, payment, product, variant and cart
  rows were unchanged throughout this sample lifecycle. Scoped TypeScript
  and real component/server fixture bundles passed.

This is local isolated web/handler evidence, not a production shipment,
payment, courier booking, real physical-device or cross-browser audit. No
external service was called. Localization is limited to implemented strings.
