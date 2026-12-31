package com.zylod.wholesale.ui.account
import com.zylod.wholesale.ui.profile.OwnerProfile
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
import java.util.UUID

internal object TaxSupportHandoff{
 internal data class Ref(val key:String,val doc:String,val owner:String,val profile:String,val origin:String,val token:String,val until:Long)
 @Volatile private var last:Ref?=null
 @Synchronized fun prepare(doc:TaxDoc,who:OwnerProfile,origin:String,token:String):String?{val profile=who.supplierProfile?.id?:return null;if(!doc.valid()||!who.valid()||who.userType!="supplier"||origin.isBlank()||token.isBlank())return null
  val k=UUID.randomUUID().toString();last=Ref(k,doc.id,who.id,profile,origin,token,System.currentTimeMillis()+15*60_000);return k}
 fun resolve(k:String,origin:String?,token:String?)=last?.takeIf{it.key==k&&it.origin==origin?.trimEnd('/')&&it.token==token&&System.currentTimeMillis()<=it.until}
}
@Serializable internal data class TaxHelpMessage(val category:String="account",val priority:String="medium",val subject:String,val description:String)
internal fun taxHelpMessage(doc:String,bn:Boolean)=if(bn)TaxHelpMessage(subject="টিআইএন সনদের নথি পর্যালোচনা",description="আমার প্রতিষ্ঠানের সনদের মার্কেটপ্লেস পর্যালোচনার অবস্থা জানতে চাই। নথির রেফারেন্স: "+doc)else TaxHelpMessage(subject="TIN certificate marketplace review",description="Please check the marketplace review status of my business certificate. Document reference: "+doc)
@Serializable internal data class TaxHelpTicket(val id:String,val supplierId:String,val status:String,val subject:String,val description:String)
@Serializable internal data class TaxHelpReceipt(val id:String,val category:String,val priority:String,val status:String,val createdAt:String)
@Serializable internal data class TaxHelpResult(val success:Boolean,val data:TaxHelpTicket,val filingReceipt:TaxHelpReceipt)
@Serializable internal data class TaxHelpPending(val key:String,val bengali:Boolean,val ticketId:String?=null)
internal interface TaxHelpApi{
 @POST("api/supplier/support")suspend fun submit(@Header("Idempotency-Key") key:String,@Body body:TaxHelpMessage):Response<TaxHelpResult>
 @GET("api/supplier/support/{id}?limit=1")suspend fun read(@Path("id") id:String):Response<RightsReply<TaxHelpTicket>>
}
