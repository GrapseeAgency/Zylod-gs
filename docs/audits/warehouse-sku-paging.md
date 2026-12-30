# Warehouse reconciliation: page concrete sellable SKUs

Previously, an exact option SKU query returned all 33 siblings; a requested limit of five returned 34 rows when the same catalog also contained a base SKU. The query filtered and paged product parents, then expanded all options.

Search parameters now select the exact base or variant row before keyset pagination. Matching a product name/parent SKU intentionally includes its options, while searching one option's own SKU/name/value returns that matching option. Literal punctuation is not a wildcard. New continuations bind the supplier and query and can resume inside a large option family; prior product-ID continuations still skip that entire product. The whole parent inventory is still checked for consistency before displaying any individual SKU.

Seven actual HTTP checks covered an exact option, 5+5+5+5+5+5+4 stable rows without missing/duplicate items, literal punctuation, old/new cursors, no count/reservation changes and detection of a parent stock mismatch during a narrow search. The unchanged production warehouse panel was exercised in Chromium at 360 and 1280 px: 15+15+4 rows, keyboard paging and exact option search. Eight exact-measurement regression checks, scoped TypeScript and lint passed. These are synthetic counts, not physical inventory acceptance.
