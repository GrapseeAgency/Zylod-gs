package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.data.api.*

internal fun archivePage(previous:List<CommercialSummary>,page:CommercialArchive,scoped:Boolean):Pair<List<CommercialSummary>,CommercialPosition?>? {
    val rows=page.data?:return null
    val meta=page.meta?:return null
    if(!page.success || rows.any{it.id.isBlank() || it.invoiceNumber.isBlank() || it.orderNumber.isBlank() ||
            it.documentType !in setOf("supplier_order_statement","order_statement") || (scoped && it.documentType!="supplier_order_statement")})return null
    if(meta.hasMore && (meta.nextCursor.isNullOrBlank() || meta.nextBefore.isNullOrBlank() || rows.isEmpty()))return null
    return (previous+rows).distinctBy{it.id} to meta.takeIf{it.hasMore}
}

