package com.zylod.wholesale.ui.theme

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext

/** Human labels use the device owner's explicit app choice; payloads never use display digits. */
enum class ZylodLanguage(val code: String) {
    Bengali("bn"), English("en");
    fun choose(bn: String, en: String) = if (this == Bengali) bn else en
    fun digits(value: String) = if (this == English) value else value.map {
        if (it in '0'..'9') ('০'.code + it.code - '0'.code).toChar() else it
    }.joinToString("")
    companion object { fun from(code: String?) = if (code == "en") English else Bengali }
}
private const val KEY = "confirmed_app_language"
private fun prefs(context: Context) = context.getSharedPreferences("zylod_config", Context.MODE_PRIVATE)
internal fun storeConfirmedLanguage(context: Context, code: String?) {
    if (code == "bn" || code == "en") prefs(context).edit().putString(KEY, code).apply()
}
val LocalZylodLanguage = staticCompositionLocalOf { ZylodLanguage.Bengali }
@Composable fun zText(bn: String, en: String) = LocalZylodLanguage.current.choose(bn, en)
@Composable internal fun rememberZylodLanguage(): ZylodLanguage {
    val context = LocalContext.current.applicationContext
    val store = remember(context) { prefs(context) }
    var code by remember(store) { mutableStateOf(store.getString(KEY, null)) }
    DisposableEffect(store) {
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { shared, key -> if (key == KEY) code = shared.getString(KEY, null) }
        store.registerOnSharedPreferenceChangeListener(listener)
        code = store.getString(KEY, null)
        onDispose { store.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return ZylodLanguage.from(code)
}
