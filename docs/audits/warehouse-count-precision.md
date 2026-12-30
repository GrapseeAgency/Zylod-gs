# SKU count declarations: no silent decimal rounding

The previous warehouse PATCH accepted a submitted 3.2500004 location count and persisted 3.25 along with a new reconciliation revision. New location and unallocated declarations now use the actual submitted decimal digits before conversion to database floats. Exact nonnegative hundredths, zero, Bengali digits and equivalent exponent/trailing-zero expressions are accepted under the existing maximum and exact stock-conservation checks. One nonrepresentable count rejects the entire request before saving anything.

Historical rows are not rewritten; an existing off-grid declaration is not certified current. This change records a reported measurement, not a physical stock reservation.

Verification: the original wrong acceptance was reproduced in a disposable database. Eight current real HTTP checks exercised location and unallocated inputs, a nonzero amount below floating-point range, a second invalid row in a batch, conservation, genuine precision, zero, preserved timestamps/rows and a legacy off-grid declaration. Seven existing seller/warehouse declaration checks passed; focused TypeScript and lint passed. No live infrastructure or physical stock was used.
