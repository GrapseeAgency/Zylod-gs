package com.zylod.wholesale.ui.paychoice

/** A narrow read-only handoff. Never serialize a merchant destination,
 * account identifier, wallet credential, checkout amount or order token here. */
internal enum class ManualRail(val key: String) {
    Bkash("bkash"), Nagad("nagad");
    val reviewQuery: String get() = "reviewManual=" + key
    fun configured(bkash: Boolean?, nagad: Boolean?): Boolean =
        when (this) { Bkash -> bkash == true; Nagad -> nagad == true }

    companion object {
        fun fromReviewQuery(query: String): ManualRail? = entries.singleOrNull { it.reviewQuery == query }
    }
}
