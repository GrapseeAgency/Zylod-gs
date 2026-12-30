# Timeline: current shipment status is not an observed delivery

The dedicated timeline previously inferred whole-order status from its first shipment, returned five guessed milestones per shipment, and described a recorded delivered status as signed for by its recipient. A restored two-supplier fixture reproduced all three mistakes. A tracking row for packing is not evidence of a subsequent dispatch or delivery signature.

The endpoint projects the same scoped order detail as the actual buyer and supplier views. Per shipment it distinguishes the current untimed status, observed tracking rows, and the buyer's own recorded receipt timestamp. The order-level summary uses all visible shipments and supplier IDs, not seller names. The web timeline uses the same shipment projection, and a lack of listed payment rows does not imply the order is unpaid.

The loopback regression is `scripts/qa/recorded-order-timeline-smoke.mjs`. A buyer confirmed receipt of the delivered shipment and both suppliers read their own timelines. The cancelled sibling never acquired that receipt; there was no invented dispatch, signature or coordinate. A styled Chromium rehearsal renders the real web page and refreshes by keyboard at 360 and 1280px. These are synthetic source/handler and web-component checks, not a carrier, native-device or production rehearsal.
