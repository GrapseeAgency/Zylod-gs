# Keep unresolved recorded pack counts out of new procurement snapshots

The ordinary purchase-review contract recognizes a null or one-size pack as a plain purchase unit and a valid size above one as a bundle. A stored size below one is not evidence of a plain unit. The shared live RFQ/SKU projection previously turned such values into null: a listing with a recorded 0.5 count could be filed as whole kilograms on an RFQ, sample or linked private inquiry.

The live SKU projection now rejects an unusable purchase basis. It does not convert an unknown count, change quantities or repair catalog history. Product-linked ordinary requests can resume after the seller clarifies the listing. Plain units and real fractional packs above one are preserved, and lookup/parsing of historical stored receipts remains independent of current catalog availability. Existing records that already lost the original pack cannot be retrospectively certified.

The standalone disposable entry-point regression is `scripts/qa/procurement-recorded-pack-smoke.mjs`. No live orders, payments, shipment, or external communications are involved.
