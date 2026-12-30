// Product authoring and order settlement currently support BDT only. Older
// imported catalog data can still name a different currency. A browsing FX
// preference is not an agreed exchange rate for an order.
export function unsupportedPurchaseCurrency(currency:unknown,language:'en'|'bn'='en'):string|null {
  if(currency==='BDT')return null
  const label=typeof currency==='string'&&/^[A-Z]{3}$/.test(currency)?currency:null
  if(language==='bn')return label ? `এই পণ্যের মূল্য ${label}-তে দেওয়া। অর্ডারের জন্য শুধু BDT গ্রহণযোগ্য; মুদ্রা রূপান্তর করা হয়নি।` : 'এই পণ্যের BDT মূল্য যাচাই করা যায়নি। মুদ্রা রূপান্তর করা হয়নি।'
  return label ? `This listing is priced in ${label}. Checkout accepts BDT only; no exchange rate is applied.`
    : 'This listing has no verified BDT price. No exchange rate is applied.'
}
