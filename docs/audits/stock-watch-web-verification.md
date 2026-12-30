# Buyer stock-watch verification

The buyer archive now separates current listing/variant evidence, notification history, and the state of the watch. Unknown legacy variant stock and price are not rendered as zero. The create surface offers an explicit whole-listing or exact variant choice; a selected variant remains the watch target even when every variant is sold out. Only a confirmed create or an explicit existing-active-watch response enables the active label.

## Disposable browser proof

Tested the actual rendered archive and creation components with the real navigation, auth and locale stores, production React bundle and application stylesheet. The loopback server used the repository's actual search, product, watch GET/POST/DELETE and language handlers with a new disposable SQLite database and buyer session. Backend tested at 1fdc84e2; these tests did not cover the entire deployed app shell, push transport or physical devices.

At 320, 360, 768 and 1440 CSS pixels (English and Bangla), each buyer journey:
- distinguished an exact red variant with 1.25 bundles of 50 pcs at ৳875.25/bundle from a removed historical variant with unknown stock and price;
- retained an active watch even when the item had positive stock, without claiming a message had been sent; distinguished a seeded recorded in-app notice from a historical status lacking notice evidence;
- reached older watches via the keyboard, including a row beyond the first 20;
- searched the real products endpoint, chose the blue variant rather than the in-stock red sibling, created the watch (HTTP 201), verified the exact blue variant's ৳907.25/bundle terms in the archive, and cancelled it (HTTP 200);
- fit the viewport without document-level horizontal overflow or client exceptions.

An additional race changed the fixture's blue stock between review and submit: the real API returned 409 for changed availability, the page reported the failure, and it did not claim a watch was activated. No orders, payments or external notifications were sent.
