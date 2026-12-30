package com.zylod.wholesale.ui.catalog

import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.ui.home.homeOffer
import com.zylod.wholesale.ui.wallet.formatBdt
import java.security.MessageDigest
import java.text.NumberFormat
import java.util.Locale

/** The two actual Home catalog destinations share one typed browsing
 * contract. Query and endpoint identity are part of the offline cache key. */
internal data class BrowseCatalogQuery(
    val category: String?,
    val search: String? = null,
    val brand: String? = null,
    val categoryRequired: Boolean = false,
    val categoryId:String?=null,val sortBy:String="soldCount",val sortOrder:String="desc",val startPage:Int=1,val limit:Int=20,
    val minPrice:String?=null,val maxPrice:String?=null,val maxMoq:String?=null,val supplier:String?=null,val supplierId:String?=null,
    val clearance:Boolean=false,val seasonal:Boolean=false,val malformed:Boolean=false,
) {
    val valid: Boolean get() = catalogFilterIssue(this)==null

    fun cacheKey(serverBase: String): String {
        val fields = listOf("native-catalog-v2", serverBase.trimEnd('/'), categoryRequired.toString(),
            category.orEmpty(), search.orEmpty(), brand.orEmpty(),categoryId.orEmpty(),sortBy,sortOrder,startPage.toString(),limit.toString(),minPrice.orEmpty(),maxPrice.orEmpty(),maxMoq.orEmpty(),supplier.orEmpty(),supplierId.orEmpty(),clearance.toString(),seasonal.toString(),malformed.toString())
        val bytes = fields.joinToString("") { field -> "${field.length}:$field" }.toByteArray(Charsets.UTF_8)
        return MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }
}

internal data class BrowseCardTerms(
    val priceLabel: String?,
    val minimumLabel: String?,
    val packageLabel: String?,
    val note: String?,
)

/** Use precisely the same purchasable minimum terms as the reference Home,
 * without claiming base price, one-piece price or nonexistent availability. */
internal fun browseCardTerms(product: ProductDto, language: com.zylod.wholesale.ui.theme.ZylodLanguage=com.zylod.wholesale.ui.theme.ZylodLanguage.English): BrowseCardTerms {
    val offer = homeOffer(product)
    val min = product.moq
    val variants = product.variants
    val issue = when {
        product.currency?.trim()?.let{!it.equals("BDT",ignoreCase=true)}==true -> "Ordinary BDT purchase unavailable"
        !min.isFinite() || min <= 0 -> "Check minimum order"
        product.maxOrderQty?.let { !it.isFinite() || it < min } == true -> "Review current order limit"
        !product.stockQuantity.isFinite() || product.stockQuantity < min -> "Below minimum stock"
        variants != null && variants.isNotEmpty() &&
            variants.none { it.stockQuantity.isFinite() && minOf(it.stockQuantity, product.stockQuantity) >= min } ->
            "No variant meets the minimum"
        else -> null
    }
    val native=com.zylod.wholesale.ui.home.homeCommercialText(offer,language)
    val buyingNote=issue ?: if(!variants.isNullOrEmpty())"Choose buying variant" else null
    if(language==com.zylod.wholesale.ui.theme.ZylodLanguage.Bengali){
        val text=when(buyingNote){
            "Ordinary BDT purchase unavailable"->"সাধারণ টাকায় কেনাকাটা চালু নেই"
            "Check minimum order"->"ন্যূনতম অর্ডার যাচাই করুন"
            "Review current order limit"->"বর্তমান অর্ডারের সীমা যাচাই করুন"
            "Below minimum stock"->"ন্যূনতম অর্ডারের জন্য মজুত কম"
            "No variant meets the minimum"->"কোনো বিকল্পেই ন্যূনতম অর্ডারের মজুত নেই"
            "Choose buying variant"->"কেনার বিকল্প বেছে নিন"
            else->null
        }
        return BrowseCardTerms(if(issue==null && offer.price!=null)native.price+(native.each?.let{" / "+it}?:"") else null,
            native.minimum,native.contents,text)
    }
    val price = offer.price?.takeIf { issue == null && it.isFinite() && it > 0 }?.let {
        val amount = if (offer.currency == "BDT") formatBdt(it)
        else offer.currency + " " + NumberFormat.getNumberInstance(Locale.US).format(it)
        (if (offer.from) "From " else "") + amount + (offer.orderUnit?.let { unit -> " / $unit" } ?: "")
    }
    return BrowseCardTerms(price, offer.minimumLabel, offer.packageLabel,
        issue ?: if (!variants.isNullOrEmpty()) "Choose buying variant" else null)
}
