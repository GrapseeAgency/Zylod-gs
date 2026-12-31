package com.zylod.wholesale.ui.account

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
internal enum class AppearanceKind(val default:String,val choices:List<String>){
 LANGUAGE("bn",listOf("bn","en")),THEME("light",listOf("light","dark","system"));
 fun deviceValue(stored:String?)=stored?.takeIf{it in choices}?:default
 fun accepts(v:String)=v in choices
}
@Serializable internal data class AppearanceLanguage(val language:String,val configured:Boolean)
@Serializable internal data class AppearanceTheme(val theme:String,val configured:Boolean)
@Serializable internal data class LanguageWrite(val language:String)
@Serializable internal data class ThemeWrite(val theme:String)
@Serializable internal data class AppearanceReply<T>(val success:Boolean,val data:T)
internal interface AppearanceApi{
 @GET("api/profile/language")suspend fun language():Response<AppearanceReply<AppearanceLanguage>>
 @GET("api/profile/theme")suspend fun theme():Response<AppearanceReply<AppearanceTheme>>
 @PATCH("api/profile/language")suspend fun language(@Body b:LanguageWrite):Response<AppearanceReply<AppearanceLanguage>>
 @PATCH("api/profile/theme")suspend fun theme(@Body b:ThemeWrite):Response<AppearanceReply<AppearanceTheme>>
}
internal data class AccountAppearance(val value:String,val settingsRowExists:Boolean)
internal suspend fun AppearanceApi.readChoice(kind:AppearanceKind):AccountAppearance?=when(kind){
 AppearanceKind.LANGUAGE->language().let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&kind.accepts(it.data.language)}?.data?.let{AccountAppearance(it.language,it.configured)}}
 AppearanceKind.THEME->theme().let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&kind.accepts(it.data.theme)}?.data?.let{AccountAppearance(it.theme,it.configured)}}
}
internal suspend fun AppearanceApi.writeChoice(kind:AppearanceKind,v:String):AccountAppearance?{
 require(kind.accepts(v))
 return when(kind){
  AppearanceKind.LANGUAGE->language(LanguageWrite(v)).let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.configured&&it.data.language==v}?.data?.let{AccountAppearance(v,true)}}
  AppearanceKind.THEME->theme(ThemeWrite(v)).let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.configured&&it.data.theme==v}?.data?.let{AccountAppearance(v,true)}}
 }
}
