# Stocked seller listing: equivalent plain units

The catalog and checkout define bundleSize=null and bundleSize=1 as the same plain purchasing unit. The seller editor previously treated switching between those representations as a repack and refused an otherwise ordinary name edit on stocked goods.

Using the existing reviewed-purchase-basis normalization, an equivalent metadata edit no longer changes the inventory revision or invalidates a recorded warehouse count. A different base unit, an actual pack-size change, or a stale editor still needs the existing protections.

The real previous handler returned 409 PRODUCT_PACK_IN_USE for the equivalent change. Seven real route checks cover both representations, true pack/base-unit rejection, stale update rejection, and unchanged inventory. Against 4.25 units of disposable marketplace stock, the real location declaration remained current at 3.25 in one fixture location plus 1 unallocated; no extra location record, order or payment appeared. Scoped TypeScript and lint passed. No physical warehouse inventory or production data was touched.
