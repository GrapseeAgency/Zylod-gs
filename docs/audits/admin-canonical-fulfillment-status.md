# Canonical actual parent fulfillment evidence across admin reads

The existing admin order list, return order-context serializer and analytics
used an older coarse derived status: processing, shipped, delivered,
cancelled. This can misstate a legitimate multi-supplier purchase or fully
returned shipment. In disposable actual ordinary flows:
- a buyer purchased two independently fulfilled supplier shipments. One
  delivered while the other shipped; the buyer's canonical parent status was
  `partial`, but all three admin reads said `shipped`;
- the actual delivered goods were returned and received through the existing
  approval/physical receipt workflow. With one returned and another delivered,
  the parent remained `partial`; admin reads reported `processing`;
- a separate actual whole-shipment return resulted in the real shipment
  `returned`. Existing admin reads and analytics called it `processing`.
The old-handler baseline passed both assertions. The actual payment references
were synthetic manual records strictly within the isolated database; no real
provider, payment, refund transfer, third party or delivery was contacted.

The existing read responses retain their older coarse `status` and analytics
`counts.ordersByStatus` compatibility fields, but now also expose:
- `fulfillmentStatus` on `GET /api/admin/orders` rows, existing serialized
  admin return `order` context (including actual review responses), and
  analytics `recentOrders`.
- `counts.ordersByFulfillmentStatus` on existing admin analytics, with the
  exact canonical parent outcome for each actual order exactly once.
  Its values are pending, confirmed, packed, shipped, delivered, cancelled,
  returned and partial. Existing actual per-shipment statuses and counts
  remain distinct from this parent projection. Payment status is unchanged
  and separate; the older coarse fields are not the canonical display.
- The exact projection uses the existing shared actual
  `overallOrderStatus`, the same one used by buyer order history.

No fulfillment, shipping, payment, return decision, refund or inventory write
is introduced or changed. Existing admin order status filters continue to
select orders with the selected actual shipment status, not the parent
aggregate.

`scripts/qa/admin-fulfillment-status-smoke.mjs` uses actual handlers over
loopback and a freshly marked disposable SQLite database. Corrected **4/4**
assertions prove cross-view status parity for actual partial delivered/shipped,
partial returned/delivered and completely returned shipments; unchanged
legacy fields; actual analytics counts and separate shipment/payment facts;
and read-only state. The previous handler can reproduce baseline with
`QA_EXPECT_OLD_ADMIN_FULFILLMENT=1`. Scoped TypeScript, ESLint, prior admin
return history (7) and receipt evidence (8) also passed. Standalone ordinary
workflow smoke, not an integrated general launch-runner claim.
