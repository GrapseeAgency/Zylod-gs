package com.zylod.wholesale.ui.sellerops

import android.net.Uri
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.orderdetail.parseBuyerId

internal fun sellerArchiveOwner(): String? =
    if (SessionManager.token().isNullOrBlank()) null else parseBuyerId(SessionManager.userJson())?.takeIf { it.isNotBlank() }

internal fun sellerArchiveScope(base: String, owner: String): String =
    Uri.encode(base.trimEnd('/')) + "|" + Uri.encode(owner)
