package com.zylod.wholesale.ui.account
import androidx.compose.runtime.Composable
@Composable fun ThemeSettingsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit){
 ReviewedAppearanceScreen(AppearanceKind.THEME,onBack,openPage)
}
