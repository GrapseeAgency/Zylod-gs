package com.zylod.wholesale.ui.home

import com.zylod.wholesale.ui.theme.ZylodLanguage
import java.math.BigDecimal
import java.math.RoundingMode
import java.util.Locale

/** Translate only recognized commercial units. Never treat kg as a piece,
 * guess the unit of an unlabeled listing, or translate a vendor's SKU/name. */
internal fun homeUnit(unit: String, language: ZylodLanguage): String {
    if(language == ZylodLanguage.English) return unit
    return when(unit.lowercase(Locale.ROOT)) {
        "pcs", "pc", "piece", "pieces" -> "পিস"
        "kg", "kilogram", "kilograms" -> "কেজি"
        "g", "gram", "grams" -> "গ্রাম"
        "l", "liter", "litre", "liters", "litres" -> "লিটার"
        "ml" -> "মিলি"
        "pack", "packs" -> "প্যাক"
        "bundle", "bundles" -> "বান্ডিল"
        "carton", "cartons" -> "কার্টন"
        "set", "sets" -> "সেট"
        "box", "boxes" -> "বাক্স"
        "pair", "pairs" -> "জোড়া"
        "bag", "bags" -> "ব্যাগ"
        "roll", "rolls" -> "রোল"
        "dozen", "dozens" -> "ডজন"
        "m", "meter", "metre", "meters", "metres" -> "মিটার"
        else -> unit
    }
}

internal fun homeNumber(value: Double, language: ZylodLanguage): String {
    val raw = BigDecimal.valueOf(value).setScale(2, RoundingMode.HALF_UP)
    val parts = (if(raw.stripTrailingZeros().scale() <= 0) raw.setScale(0).toPlainString() else raw.toPlainString()).split('.')
    val integer = parts[0]
    val grouped = if(language == ZylodLanguage.Bengali && integer.length > 3)
        integer.dropLast(3).reversed().chunked(2).joinToString(",").reversed()+","+integer.takeLast(3)
    else integer.reversed().chunked(3).joinToString(",").reversed()
    return language.digits(grouped + (parts.getOrNull(1)?.let { ".$it" } ?: ""))
}

internal data class HomeCommercialText(val price:String,val each:String?,val minimum:String?,val contents:String?)
internal fun homeCommercialText(offer: HomeOffer, language: ZylodLanguage): HomeCommercialText {
    val t = language::choose
    val each = offer.orderUnit?.let { homeUnit(it,language) }
    val amount = offer.price?.let { price ->
        (if(offer.currency == "BDT") "৳" else offer.currency+" ") + homeNumber(price,language)
    }
    val minimum = if(language == ZylodLanguage.English) offer.minimumLabel
        else offer.minimumQuantity?.let { "ন্যূনতম " + language.digits(it) + (each?.let { u -> " $u" } ?: "") }
    val contents = if(language == ZylodLanguage.English) offer.packageLabel
        else offer.packQuantity?.let { "প্রতি বান্ডিলে " + language.digits(it) + (offer.baseUnit?.let { u -> " "+ homeUnit(u,language) } ?: "") }
    return HomeCommercialText(
        price = if(amount==null) t("দাম দেখুন","See price") else if(offer.from)
            t("$amount থেকে","From $amount") else amount,
        each = each.takeIf { amount != null }, minimum = minimum, contents = contents,
    )
}

/** Interface labels only. Server product/supplier names do not go through this table. */
internal fun ZylodLanguage.homeTool(label: String) = choose(when(label) {
    "Photo Search" -> "ছবি দিয়ে খুঁজুন"; "QR Scan" -> "কিউআর স্ক্যান"; "Barcode Scan" -> "বারকোড স্ক্যান"
    "Advanced Search" -> "বিস্তারিত অনুসন্ধান"; "RFQ" -> "দরপত্র"; "Voice Search" -> "ভয়েস অনুসন্ধান"
    "Explore" -> "ঘুরে দেখুন"; "Trending" -> "জনপ্রিয় পণ্য"; "Flash Sale" -> "ফ্ল্যাশ সেল"
    "Daily Deals" -> "আজকের অফার"; "New Arrivals" -> "নতুন পণ্য"; "Clearance" -> "ক্লিয়ারেন্স"
    "Seasonal" -> "মৌসুমি অফার"; "Brands" -> "ব্র্যান্ড"; "Categories" -> "ক্যাটাগরি"
    "Coupons" -> "কুপন"; "Suppliers" -> "সরবরাহকারী"; "Inspections" -> "পরিদর্শন"
    "My cart" -> "আমার কার্ট"; "My orders" -> "আমার অর্ডার"; "Top Deals" -> "সেরা অফার"
    "Bulk Orders" -> "বাল্ক অর্ডার"; "Support" -> "সহায়তা"; "Cross-border" -> "আন্তঃসীমান্ত"; "Factory Direct" -> "কারখানা থেকে"
    else -> label
}, label)
