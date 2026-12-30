package com.zylod.wholesale.ui.theme

/** Human labels use the device owner's explicit app choice; payloads never use display digits. */
enum class ZylodLanguage(val code: String) {
    Bengali("bn"), English("en");
    fun choose(bn: String, en: String) = if (this == Bengali) bn else en
    fun digits(value: String) = if (this == English) value else value.map {
        if (it in '0'..'9') ('০'.code + it.code - '0'.code).toChar() else it
    }.joinToString("")
    companion object { fun from(code: String?) = if (code == "en") English else Bengali }
}
