# Manually entered configured quote weight

The shared public shipping calculator, logistics calculator and operator quote tester used the generic BDT/purchase-quantity hundredths parser for chargeable kg. A real styled before-fix browser fixture confirmed a Bengali 0.423kg entry could not be submitted, even though a configured rate began at exactly that measured weight; 0.42kg submitted and selected the lower rate.

The weight-specific input retains the current checkout's full calculated shipment precision (five kg decimal places) as integer ticks and sends the exact decimal, with the existing verified 0..100,000kg manual estimate cap. Blank remains invalid; an intentionally entered zero in the configured rate tester is not treated as a known product measurement. Goods subtotal BDT and optional dimensional illustration continue to use their existing hundredths parsing. The public quote endpoint, rate book, amounts and separate shipping policy are unchanged.

Evidence:
- The original form rejected the valid localized 0.423 kg input before requesting a rate.
- Corrected actual styled shared component on local synthetic configured rates: six actual GETs. Bengali 0.423kg sent as exactly 0.423, selected 21.25 BDT; 0.42299kg sent exactly, selected 10.25 BDT. A legitimate 0.00001kg estimate worked; explicit zero and the 100,000kg ceiling worked; blank, invalid grouping, signs/exponents, incomplete, excessive decimal digits and above-ceiling weight did not issue a query. Bengali 300.25 BDT sent exactly while 300.251 was refused without altering the amount grid.
- Actual 320/360/768/1440 CSS-pixel reflow checks passed, scoped TypeScript and browser bundle passed. The existing explicit decimal smoke now passes 36 prior hundredths cases plus 22 weight-specific cases; it is already in the guarded launch runner.
- This was a read-only estimate test with a disposable database and actual handlers; no sale, payment, courier booking or real physical availability is asserted.
