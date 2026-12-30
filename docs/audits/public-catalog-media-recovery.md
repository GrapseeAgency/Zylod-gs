# Recovering seller-uploaded catalog media

A listing record stores public URLs, not image or video bytes. A correct database restore does not by itself restore the product photo. The uploader returns `/uploads/products/<uuid>.<extension>` and `/uploads/videos/<uuid>.<extension>`. Its existing `PRODUCT_MEDIA_UPLOAD_DIR` option places both families in one flat storage directory. The product and video HTTP routes read generated filenames from that same location. Without that option, the existing defaults are `public/uploads/products` and `public/uploads/videos`. A large clip can be read using a standard byte range. Neither route is a general file browser or a route for verification documents.

## Local recovery acceptance

In the guarded finance fixture, after its existing synthetic financial assertions, a verified supplier uploads a new PNG and a locally synthesized one-frame WebM, creates a 12-piece pack listing (MOQ 2, BDT 74.50 per pack), and an administrator approves it. Guest catalog search and product detail must show the very same product ID, pack, MOQ and price, with the original image/clip URLs. A read of each URL must yield the recorded byte digest and MIME; a partial clip request must yield the correct bytes. HTML, a default image, or a different seller asset does not pass.

With fixture writers stopped, the restore drill copies the complete SQLite database, its private verification directory, and its separate public media directory. It starts a new candidate process using the *copies*, repeats the buyer API and byte checks, and verifies the database and file inventories. Source uploads alone are not recovery evidence. Other historical fixture restores retain their existing private-file and database checks; they do not implicitly test media they never uploaded.

## Deployment acceptance remains open

Use the actual planned public asset volume or object store and distinct owner-only private storage. Rehearse a consistent recovery point, then check actual product browsing and media playback on a newly deployed instance without access to the old disk. External seller video links and remotely hosted pictures need their own availability policy; an external URL is not a copied asset. This fixture does not establish provider durability, a retention interval, live RTO/RPO, customer traffic performance or an authorized production restore. Gate 42 remains partial.
