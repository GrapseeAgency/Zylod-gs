package com.zylod.wholesale.data.api

/** Transliterate decimal digits at the input boundary; callers still validate scale and range. */
fun normalizedQuantityInput(raw: String): String = buildString {
    raw.trim().forEach { char ->
        val digit = Character.digit(char, 10)
        append(when {
            digit >= 0 -> ('0'.code + digit).toChar()
            char == '\u066B' -> '.'
            else -> char
        })
    }
}
