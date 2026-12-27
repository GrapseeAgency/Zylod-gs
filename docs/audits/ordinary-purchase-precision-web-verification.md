# Ordinary purchase precision and responsive controls

This web slice makes the buyer-facing product and cart input agree with the existing exact hundredth-quantity backend contract. Entered Bengali or Latin text is preserved rather than silently stripped, rounded or raised to minimum. The actual purchasing unit (including bundle pack count), chosen variant, live MOQ/max/stock, and canonical current price are shown. An unresolved selected cart line blocks checkout; an unselected line remains independent. Mixed kg/bundle quantities are not summed into a misleading single unit count. Non-BDT browsing amounts correctly convert the recorded BDT value, with actual BDT goods amount explicit; no settlement conversion is invented.

The mobile PDP had a real finite-tier bug (last tier retained outside its maximum) and a quantity control that only stepped by 10. Mobile and desktop now share exact validation and finite tier semantics, native button keyboard selection/pressed state and reachable 44px controls. The mobile PDP's own header no longer duplicates the shell's generic title. Actual commercial prices, order/cart endpoints and shipping/quote contracts remain intact.

## Disposable local verification
- Scoped strict TypeScript and real browser + loopback handler bundles passed. Generated the isolated QA Prisma client and migrated only copied synthetic SQLite fixtures; no deployment/provider or production data.
- Actual 1.25 kg MOQ product with required variant: both mobile and desktop retained invalid typed 1.234/1.235 (Bengali and Latin) without rounding or enabling purchase. Mobile keyboard Enter selected the actual variant. Both displayed 2.01 kg at real finite ৳75 tier = ৳150.75, and 3.01 kg outside the tier at actual base ৳100 = ৳301.00.
- Actual mobile cart POST 201 added the selected exact variant. Real 50-piece pack from a different supplier displayed USD $0.83 per bundle and ≈$0.02 per base piece at the fixture's actual baseline rate, with actual goods amount ৳500.00. No raw taka amount was mislabeled as USD.
- Real cart invalid Bengali ১.২৩৫ produced no PUT and blocked selected checkout. Explicit valid Bengali ২.৫০ produced successful actual PUT storing exactly 2.5 kg with the original variant; second supplier line remained exactly 5 bundles of 50 pieces. Keyboard selection deselected only the invalid draft's line and reached canonical checkout for the other selected line. No order was placed.
- Actual styled PDP at 320/360 and 768/1440 CSS px: no horizontal document overflow, one main and one actual product heading. Cart at 320/360/768/1440: no overflow, one main and one actual cart heading.
- Actual orders, suborders, order lines, payment rows, and product/variant stock were unchanged by all purchase/cart browser checks.

This is actual local browser/component/request-handler evidence for the stated pathways, not physical-device, production deployment or entire-site accessibility certification.
