# Saved search: nominal listing price vs comparable purchase bases

A saved term may match pieces, kilograms and several different packs. Its existing numeric target and lowest matching BDT listing price are explicitly nominal. A cheaper piece is not a cheaper pack, and no savings rate can be inferred. Neither existing targets nor buyer preferences are rewritten.

The authenticated read groups actual eligible catalog listings by original base unit and exact pack (null/one plain unit are equivalent). For each matched group it returns the lowest nominal base price, actual listing identity, MOQ, and match count. Ties resolve by listing ID. A legacy missing/unusable basis contributes only to nominal totals and unknownBasisMatchCount. This is not a variant- or quantity-adjusted quote, fulfillment assurance or freight calculation.

Fifteen real route checks passed in a disposable database, including pairs of piece and 24-piece listings, a kilogram listing, unknown historical basis, active/approved BDT filtering, concurrent edits and unaltered saved terms. Scoped TypeScript and lint passed.
