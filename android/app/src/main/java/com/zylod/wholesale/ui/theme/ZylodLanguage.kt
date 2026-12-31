package com.zylod.wholesale.ui.theme

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext

private const val KEY = "confirmed_app_language"
private fun prefs(context: Context) = context.getSharedPreferences("zylod_config", Context.MODE_PRIVATE)
internal fun storeConfirmedLanguage(context: Context, code: String?) {
    if (code == "bn" || code == "en") prefs(context).edit().putString(KEY, code).apply()
}
internal fun persistReviewedLanguage(context:Context,v:String):Boolean = v in setOf("bn","en")&&runCatching{prefs(context).edit().putString(KEY,v).commit()}.getOrDefault(false)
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
