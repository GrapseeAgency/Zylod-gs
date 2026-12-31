package com.zylod.wholesale.ui.account
import androidx.compose.runtime.Composable
@Composable fun LanguageSettingsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit){
 ReviewedAppearanceScreen(AppearanceKind.LANGUAGE,onBack,openPage)
}
