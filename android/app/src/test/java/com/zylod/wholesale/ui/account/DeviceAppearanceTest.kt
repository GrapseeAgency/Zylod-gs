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
 @Test fun sameValueDoesNotProveAnAccountFiling(){val k=AppearanceKind.LANGUAGE;val expected=AccountAppearance("bn","platform_default",0);val body=AppearanceReview("a",expected,"bn")
  assertNull(AppearanceProjection("a","language","bn","platform_default",0,true,"bn").forOwner(k,"a"));assertNull(AppearanceProjection("a","language","bn","owner_selected",1,true,"bn").forOwner(k,"other"))
  val got=AppearanceOriginal("r","a","language","account_appearance_choice",expected,AccountAppearance("bn","owner_selected",1),"2026-12-31T00:00:00Z",false)
  assertTrue(got.valid(k,body));assertFalse(got.copy(devicePreferenceChanged=true).valid(k,body));assertFalse(got.copy(result=expected).valid(k,body))
 }
}
