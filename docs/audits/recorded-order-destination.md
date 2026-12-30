# Original destination on buyer order history and supplier picking

An address book is not a shipping record. The full buyer order list and supplier picking detail used the editable address relation even when an immutable order-time snapshot existed. The same local purchase consequently had a different destination on supplier picking than on buyer order detail after an ordinary address edit.

These two views now return only the address fields actually captured for the order, including contact and coordinates only when recorded. They no longer select the current address-book record. A legacy order without a usable recorded destination returns null and `shippingAddressEvidence:"not_recorded"`, never a new address guessed from another source. The distinct older compact buyer view can still explicitly label a live-only reference as unverified; that is not supplier delivery evidence.

The guarded two-party HTTP smoke placed one **unpaid synthetic** ordinary order and separate sample request using a disposable address, then edited and deleted the address. Both buyer order views, supplier picking, and buyer/supplier sample views continued showing the original recorded street. A separate old order with no order-time evidence remained unrecorded. Both snapshot bytes, financial snapshot and stored total were unchanged. No courier, fulfillment, live order, payment or deployment.
