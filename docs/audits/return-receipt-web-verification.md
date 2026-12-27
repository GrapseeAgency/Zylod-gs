# Physical return receipt: exact inspected stock and original units

Seller's direct Return Inspection and existing Returns queue now use the same
exact non-negative quantity parser. They preserve typed input (Bengali/Latin),
reject meaningful third decimals and require a deliberate declaration for each
returned line, including zero when not resellable. Cookie-authenticated seller
sessions work without a separate bearer token. Verified original purchase
basis appears on claimed lines; recorded physical receipt and inspected
resellable quantities are kept distinct from line count, stock valuation,
financial refund and current catalog terms.

Actual styled Chromium web components and real local route handlers with
copied disposable SQLite fixtures, cookie-only buyer/seller/admin roles and
blocked non-loopback network:

- Seller direct inspection declared actual weighted variant: typed Bengali
  ১.২৩৪ remained unchanged and blocked receipt, then exact ০.৭৫ for a
  physically returned 1.25 kg. Real receipt API succeeded, recorded 1.25 kg
  physical/0.75 kg resellable, and incremented both actual variant and
  aggregate stock by exactly 0.75 kg.
- Separate seller queue received the actual 25-piece bundle: invalid 0.001
  remained invalid; explicit Bengali ০ recorded one physically returned
  bundle and zero resellable, leaving stock unchanged. Buyer/admin reloaded
  and observed the exact independent physical/restock measures and original
  units; valuation labeled not refund, actual BDT even with USD browsing.
- Existing approved historical 25-piece vs current 50-piece listing
  produced the real API 409 on seller confirmation. Original and changed pack
  numbers were visible in the error; no receipt, stock or financial change.
- Genuine historical 1.25 kg physical/0.12 kg resellable displayed even
  though the current listing had become a pack; a multi-supplier return
  displayed the independent actual 25-piece bundle/zero and kg/0.3 measures.
  In a disposable copy, removed one saved measurement declaration only to
  exercise historical unknown. UI displayed unavailable measurements, not
  guessed zero or current catalog units.
- Direct seller form, seller queue, both buyer receipt states and admin facts
  (five screens × 320/360/768/1440 CSS pixels) reflowed without horizontal
  document overflow. All three browser phases exited zero. Scoped TypeScript
  and browser/server bundle checks passed.
- Complete order/payment/refund/wallet ledger rows unchanged; the only
  intentional stock write was the exact weighted synthetic receipt. Seller
  receipt does not decide or move a refund.

This is isolated local component + actual handler behavior, not production
inventory, a physical-device audit, a bank or courier confirmation, or a
full-language/cross-browser signoff. Buyer filing and ordinary order
historical basis are independently verified in a separate slice.
