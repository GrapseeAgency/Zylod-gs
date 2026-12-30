package com.zylod.wholesale.ui.categories

import com.zylod.wholesale.data.api.CategoryDto
import java.security.MessageDigest

internal data class DirectoryCategory(val category: CategoryDto, val depth: Int)

/** Show each real row returned by the public category tree in its server order. */
internal fun directoryCategories(roots: List<CategoryDto>): List<DirectoryCategory> = buildList {
    val seen = mutableSetOf<String>()
    val stack=ArrayDeque<DirectoryCategory>()
    roots.asReversed().forEach{stack.addLast(DirectoryCategory(it,0))}
    while(stack.isNotEmpty()){
        val row=stack.removeLast()
        val category=row.category
        if(category.id.isBlank() || category.name.isBlank() || !seen.add(category.id))continue
        add(row)
        category.children.asReversed().forEach{stack.addLast(DirectoryCategory(it,row.depth+1))}
    }
}

/** API counts refer to direct relationships, not the complete descendant tree.
 * Omitted child counts are unknown; never render them as zero. */
internal fun directoryCountText(category: CategoryDto,language: com.zylod.wholesale.ui.theme.ZylodLanguage = com.zylod.wholesale.ui.theme.ZylodLanguage.English): String? = listOfNotNull(
    category.productCount?.takeIf { it >= 0 }?.let { language.choose(language.digits(it.toString())+"টি সরাসরি পণ্য","$it direct "+if(it==1)"product" else "products") },
    category.supplierCount?.takeIf { it >= 0 }?.let { language.choose(language.digits(it.toString())+" জন সরাসরি সরবরাহকারী","$it direct "+if(it==1)"supplier" else "suppliers") },
).joinToString(" · ").takeIf(String::isNotBlank)

/** Prevent another catalog origin's saved directory from being offered as a
 * valid address to browse here. The v2 prefix discards the former global cache. */
internal fun directoryCacheKey(base: String): String = "native_categories_v2_" +
    MessageDigest.getInstance("SHA-256").digest(base.trimEnd('/').toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }
