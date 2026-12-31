package com.zylod.wholesale.ui.account
import org.junit.Assert.*
import org.junit.Test
class DeviceAppearanceTest{
 @Test fun freshInstallIsBanglaLightEvenIfOsIsEnglishDark(){
  assertEquals("bn",AppearanceKind.LANGUAGE.deviceValue(null));assertEquals("light",AppearanceKind.THEME.deviceValue(null));assertEquals(ThemeController.Mode.LIGHT,ThemeController.forStorage(null));assertFalse(ThemeController.resolveDarkTheme(ThemeController.forStorage(null),true))
 }
 @Test fun onlyExplicitSystemChoiceFollowsOs(){
  assertTrue(ThemeController.resolveDarkTheme(ThemeController.forStorage("system"),true));assertFalse(ThemeController.resolveDarkTheme(ThemeController.forStorage("system"),false));assertTrue(ThemeController.resolveDarkTheme(ThemeController.forStorage("dark"),false));assertEquals("light",AppearanceKind.THEME.deviceValue("unknown"));assertEquals("en",AppearanceKind.LANGUAGE.deviceValue("en"));assertFalse(AppearanceKind.LANGUAGE.accepts("USD"))
 }
}
