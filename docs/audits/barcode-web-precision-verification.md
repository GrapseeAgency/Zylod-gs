# Exact barcode discovery and measured weight (web)

## Contract and scope

The web scanner now consumes the exact public barcode API response, rather than treating a text-search match as a scanned SKU. A matched variant retains its actual identity in the product-detail navigation and shows its recorded purchasing unit, minimum order quantity, applicable MOQ price and amount, and availability. A configurable parent listing is not represented as a specific variant. Ambiguous, missing, unavailable, and request-error states do not silently choose or fabricate a listing. The old generic scanner entry now uses the same implementation. Camera/session cleanup and torch availability are guarded; manual entry and image upload remain available. The desktop product's recorded measured kg is not rounded as though it were a purchase count.

## Verified disposable fixture

- Scoped TypeScript and local Prisma client generation passed. The exact current barcode handler passed 20 existing API cases (including literal/variant codes, supported QR references, ambiguity, visibility, input errors and no commerce writes).
- Styled Chromium with actual local handlers resolved the case-insensitive variant SKU to MOQ 0.25 at BDT 120, total BDT 30 and actual stock 0.3; navigation selected the matching variant on the real PDP. Parent-only lookup required a real variant; an independent variant used its applicable finite tier BDT 90.
- A literal punctuation/space SKU resolved to the recorded bundle MOQ 2 at BDT 80, total BDT 160. The desktop PDP showed the exact recorded 0.125 kg per bundle, not 0.13 kg.
- Actual sold-out, partial/no match, oversized-input request failure and duplicate exact-code ambiguity were distinct; ambiguity offered catalog navigation without choosing a product. The legacy generic entry resolved a supported first-party QR using the same canonical handler.
- At 320, 360, 768 and 1440 CSS px, both exact variant and ambiguous states had no horizontal document overflow (eight checks). Actual order, payment, cart, product and variant stock/price counts remained unchanged throughout.

This used a disposable synthetic SQLite catalog and local loopback handler adapter, not production, a hosted listing, physical camera, camera permission acceptance, a real device, or external visual-search provider. No full-site or physical-device sign-off is implied.
