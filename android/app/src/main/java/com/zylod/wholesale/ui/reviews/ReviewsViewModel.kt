package com.zylod.wholesale.ui.reviews

/** Shared by the native review editor. No selected product means no write target.
 * The old page-wide review cache and unrelated first-product fallback are intentionally unused. */
fun productIdFromQuery(query:String?):String?=selectedReviewProduct(query)
