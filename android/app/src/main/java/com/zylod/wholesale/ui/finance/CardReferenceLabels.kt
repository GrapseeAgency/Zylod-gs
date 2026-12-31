package com.zylod.wholesale.ui.finance

/** Only an explicitly masked four-digit wire suffix may be displayed. Reject
 * longer input rather than normalizing a broken response into a valid-looking row. */
internal fun cardSuffix(value: String?): String? =
    value?.takeIf { it.length == 4 && it.all { c -> c in '0'..'9' } }

internal fun maskedCardLabel(value: String?, bn: Boolean): String {
    val suffix = cardSuffix(value) ?: return if (bn) "শেষ চার অঙ্ক নথিভুক্ত নেই" else "Last four digits not recorded"
    return "•••• " + if (bn) suffix.map { '০' + (it - '0') }.joinToString("") else suffix
}
