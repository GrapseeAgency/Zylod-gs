# Buyer return selection: the original purchased option

Before this change, a seller's name-only catalog edit changed the item label shown to a buyer selecting an ordinary return. Neither original option SKU was provided in the order detail response.

The ordinary order detail now provides historical pickingIdentity for the matched recorded order lines, separate from the product's current catalog entry. The buyer order goods view and the return picker show the original names/option SKUs, or disclose missing original evidence. A selectable checkbox identifies its own option and SKU for keyboard/screen-reader users. Existing payment, shipment, receipt and claim-write paths are unchanged.

Four real HTTP checks proved the distinct original raw and polished finishes after a seller rename, 1.25 and 2 original six-piece bundles, a real filing of only half a polished bundle, and unchanged original financial records and stock. Actual Chromium checks on both buyer pages at 360 px English and 1280 px Bengali confirmed selecting just the intended checkbox by keyboard. Repeated after integrating the concurrent receipt/COD changes. Focused TypeScript and lint passed. Only disposable local records were used.
