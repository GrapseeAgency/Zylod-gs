# Native Home reference and QA

The native Home follows the owner's approved portrait reference: porcelain/red
surfaces, brand/action header, current delivery address and wholesale selector,
live search/scan, object-based compact categories, a real promotion carousel,
a two-column wholesale catalog and five destination tabs. The original
owner-supplied screenshot is private and is not committed as an app asset.

Catalog values are intentionally not copied from the design example. Product
photos, category IDs, address, offers, unit, actual minimum quantity, applicable
price tier, bundle sizes, real favorite state and cart count use API/session
data. A card's cart action opens native buying options instead of bypassing
variant and MOQ rules. On a compact phone the rail can scroll instead of
compressing controls; wider phones and tablets adapt the grid.

The app uses the same Lucide 0.525.0 stroke vocabulary as Zylod web. Native
Material-symbol identities are routed through one vector mapper; the drawable
brand/category artwork remains intentionally separate. See LUCIDE-LICENSE.txt.

## Verification

- Eleven focused native arithmetic/pricing tests cover actual MOQ tiers, variant
  stock/overrides, bundle purchase units, Bangla/Latin 0.01-grid input, explicit
  min/max/stock limits, integer listings and server-cart mapping.
- Native buying options retain the exact decimal MOQ and selected SKU. Cart
  additions adopt successful server receipt IDs and quantities, never queue
  an uncertain additive request. Cart edit supports explicit two-place quantity
  input and re-reads server pricing; Buy Now passes the exact validated quantity
  and variant to the existing checkout form without submitting anything.
- The native QA seed creates real disposable fractional and bundle listings.
  The explicitly paused commercial offer program is not re-enabled or mocked;
  catalog and genuine editorial banners are still required.
- The new android-home-visual GitHub Actions workflow builds the exact commit,
  seeds an isolated marketplace, installs the debug APK and checks compact and
  tall phone sizes, real discovery, wishlist and buying/cart options. It
  hard-guards the runner-local endpoint before authentication or mutations.
- Native screenshot and installable APK artifacts are from this actual Android
  workflow, not from a static preview. A device-comparison verdict must wait
  for a green run and inspection of the uploaded screenshots. The debug
  receiver verifies authenticated UI actions using a local fixture login;
  it does not by itself establish the login-form UI.

No purchase/payment or deployment is made by this QA.
