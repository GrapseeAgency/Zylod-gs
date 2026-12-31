package com.zylod.wholesale.ui.account
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
internal val displayKeys=setOf("profileVisibility","showEmail","showPhone")
internal val visibilityChoices=listOf("public","buyers","private")
internal fun validDisplayField(k:String,v:JsonElement,write:Boolean)=when(k){
 "profileVisibility"->v is JsonPrimitive&&v.isString&&v.content.length<=150&&(!write||v.content in visibilityChoices)
 "showEmail","showPhone"->v is JsonPrimitive&&!v.isString&&v.booleanOrNull!=null
 else->false
}
@Serializable internal data class DisplayState(val value:JsonElement,val source:String,val revision:Int){
 fun valid(k:String)=validDisplayField(k,value,false)&&revision>=0&&source in setOf("owner_selected","legacy_explicit","legacy_unattributed","platform_default")&&(source!="owner_selected"||revision>0)
}
@Serializable internal data class DisplayScope(val settingsOnly:Boolean,val publicContactPublication:Boolean,val storefrontDirectorySuppression:Boolean,val searchIndexSuppression:Boolean,val loginMethodsChanged:Boolean){
 fun safe()=settingsOnly&&!publicContactPublication&&!storefrontDirectorySuppression&&!searchIndexSuppression&&!loginMethodsChanged
}
@Serializable internal data class DisplayPrivacy(val ownerId:String,val fields:Map<String,DisplayState>,val effects:DisplayScope){
 fun valid(who:String)=who.isNotBlank()&&ownerId==who&&fields.keys==displayKeys&&fields.all{(k,f)->f.valid(k)}&&effects.safe()
}
@Serializable internal data class DisplayCmd(val ownerId:String,val field:String,val expected:DisplayState,val value:JsonElement,val acknowledgePreferenceOnly:Boolean){
 fun valid()=ownerId.isNotBlank()&&field in displayKeys&&expected.valid(field)&&validDisplayField(field,value,true)&&acknowledgePreferenceOnly
}
@Serializable internal data class RecordedDisplayChoice(val id:String,val ownerId:String,val field:String,val expected:DisplayState,val result:DisplayState,val filedAt:String,val source:String,val effects:DisplayScope){
 fun valid(cmd:DisplayCmd)=cmd.valid()&&id.isNotBlank()&&ownerId==cmd.ownerId&&field==cmd.field&&expected==cmd.expected&&result.value==cmd.value&&result.valid(field)&&result.source=="owner_selected"&&result.revision==expected.revision+1&&filedAt.isNotBlank()&&source=="owner_display_privacy_preference"&&effects.safe()
}
@Serializable internal data class FrozenDisplay(val key:String,val cmd:DisplayCmd)
internal interface DisplayPrivacyApi{
 @GET("api/profile/privacy")suspend fun read():Response<RightsReply<DisplayPrivacy>>
 @PATCH("api/profile/privacy")suspend fun file(@Header("Idempotency-Key") key:String,@Body cmd:DisplayCmd):Response<RightsReply<RecordedDisplayChoice>>
 @GET("api/profile/privacy")suspend fun original(@Header("Idempotency-Key") key:String):Response<RightsReply<RecordedDisplayChoice>>
}
