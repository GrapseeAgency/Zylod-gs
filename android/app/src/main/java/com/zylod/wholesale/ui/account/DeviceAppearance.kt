package com.zylod.wholesale.ui.account
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

internal enum class AppearanceKind(val field:String,val default:String,val choices:List<String>){
 LANGUAGE("language","bn",listOf("bn","en")),THEME("theme","light",listOf("light","dark","system"));
 fun deviceValue(stored:String?)=stored?.takeIf{it in choices}?:default
 fun accepts(v:String)=v in choices
}
@Serializable internal data class AppearanceReply<T>(val success:Boolean,val data:T)
@Serializable internal data class AccountAppearance(val value:String,val source:String,val revision:Int){
 val explicit get()=source in setOf("owner_selected","legacy_explicit")
 fun valid(k:AppearanceKind)=k.accepts(value)&&source in setOf("platform_default","legacy_unattributed","legacy_explicit","owner_selected")&&revision>=0&&(source!="owner_selected"||revision>0)
}
@Serializable internal data class AppearanceProjection(val ownerId:String,val field:String,val value:String,val source:String,val revision:Int,val configured:Boolean,val language:String?=null,val theme:String?=null){
 fun forOwner(k:AppearanceKind,who:String)=AccountAppearance(value,source,revision).takeIf{who.isNotBlank()&&ownerId==who&&field==k.field&&(if(k==AppearanceKind.LANGUAGE)language else theme)==value&&it.valid(k)&&configured==it.explicit}
}
@Serializable internal data class AppearanceReview(val ownerId:String,val expected:AccountAppearance,val value:String)
@Serializable internal data class AppearanceOriginal(val id:String,val ownerId:String,val field:String,val source:String,val expected:AccountAppearance,val result:AccountAppearance,val filedAt:String,val devicePreferenceChanged:Boolean){
 fun valid(k:AppearanceKind,cmd:AppearanceReview)=id.isNotBlank()&&ownerId==cmd.ownerId&&field==k.field&&source=="account_appearance_choice"&&expected==cmd.expected&&expected.valid(k)&&result.valid(k)&&result.source=="owner_selected"&&result.revision==expected.revision+1&&result.value==cmd.value&&filedAt.isNotBlank()&&!devicePreferenceChanged
}
@Serializable internal data class FrozenAppearance(val key:String,val cmd:AppearanceReview)
internal interface AppearanceApi{
 @GET("api/profile/{field}")suspend fun read(@Path("field") field:String):Response<AppearanceReply<AppearanceProjection>>
 @GET("api/profile/{field}")suspend fun original(@Path("field") field:String,@Header("Idempotency-Key") key:String):Response<AppearanceReply<AppearanceOriginal>>
 @PATCH("api/profile/{field}")suspend fun write(@Path("field") field:String,@Header("Idempotency-Key") key:String,@Body b:AppearanceReview):Response<AppearanceReply<AppearanceOriginal>>
}
internal suspend fun AppearanceApi.readChoice(k:AppearanceKind,who:String)=read(k.field).let{r->r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.forOwner(k,who)}
