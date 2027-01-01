package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.profile.OwnerReply
import com.zylod.wholesale.ui.suppliercore.*
import java.math.BigDecimal
import java.security.MessageDigest
import java.util.UUID
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.MultipartBody
import retrofit2.Response
import retrofit2.http.*

private val authorWire=Json{ignoreUnknownKeys=true;encodeDefaults=true;explicitNulls=false}
internal fun authorId(s:String?)=s!=null&&s==s.trim()&&s.isNotEmpty()&&s.length<=190&&s.none{it.isISOControl()}
private fun authorRevision(s:String?)=s!=null&&s.matches(Regex("[0-9a-f]{64}"))
private fun marketPath(s:String?,type:String)=s!=null&&s.startsWith(if(type=="image")"/uploads/products/"else"/uploads/videos/")&&s.length<500&&s.substringAfterLast('/').matches(Regex("[a-zA-Z0-9_-]+[.](png|jpeg|jpg|webp|mp4|webm)"))&&s.count{it=='/'}==3
@Serializable internal data class AuthorStore(val id:String,val companyName:String,val verificationStatus:String){fun valid()=authorId(id)&&companyName.isNotBlank()&&verificationStatus=="approved"}
@Serializable internal data class AuthorGate(val ownerId:String,val supplier:AuthorStore,val currency:String,val listingAfterFiling:String,val published:Boolean){fun valid()=authorId(ownerId)&&supplier.valid()&&currency=="BDT"&&listingAfterFiling=="pending_marketplace_moderation"&&!published}
@Serializable internal data class AuthorCategory(val id:String,val name:String,val parentId:String?)
@Serializable internal data class AuthorPreview(val ownerId:String,val supplier:AuthorStore,val categoryPath:List<AuthorCategory>,val payload:JsonObject,val reviewRevision:String,val listingAfterFiling:String,val published:Boolean){
 fun valid(g:AuthorGate,submitted:JsonObject)=g.valid()&&ownerId==g.ownerId&&supplier==g.supplier&&listingAfterFiling==g.listingAfterFiling&&!published&&authorRevision(reviewRevision)&&categoryPath.isNotEmpty()&&
    categoryPath.distinctBy{it.id}.size==categoryPath.size&&categoryPath.all{authorId(it.id)&&it.name.isNotBlank()}&&categoryPath.withIndex().all{(i,c)->c.parentId==categoryPath.getOrNull(i-1)?.id}&&categoryPath.last().id==payload["categoryId"]?.jsonPrimitive?.contentOrNull&&
    authorSameFields(submitted,payload)&&authorSameFields(payload,submitted)
}
internal fun authorSameFields(a:JsonElement,b:JsonElement):Boolean=when{
 a is JsonNull->b is JsonNull
 a is JsonObject&&b is JsonObject->a.all{(key,v)->b[key]?.let{authorSameFields(v,it)}?:(v is JsonNull&&key in setOf("weightKg","bundleSize"))}
 a is JsonArray&&b is JsonArray->a.size==b.size&&a.indices.all{authorSameFields(a[it],b[it])}
 a is JsonPrimitive&&b is JsonPrimitive->if(!a.isString&&!b.isString&&a.doubleOrNull!=null&&b.doubleOrNull!=null)runCatching{BigDecimal(a.content).compareTo(BigDecimal(b.content))==0}.getOrDefault(false)else a==b
 else->false
}
@Serializable internal data class ApprovedAsset(val ownerId:String,val supplierProfileId:String,val assetId:String,val url:String,val type:String,val mime:String,val inputSizeBytes:Long,val sizeBytes:Long,val processing:String,val filedAt:String,val publicWhenEligible:Boolean,val listingAttached:Boolean,val source:String){
 fun valid(o:String,s:String)=ownerId==o&&supplierProfileId==s&&authorId(assetId)&&assetId==url.substringAfterLast('/')&&marketPath(url,type)&&inputSizeBytes in 1..maxAssetSize(mime)&&sizeBytes>0&&filedAt.isNotBlank()&&publicWhenEligible&&!listingAttached&&source=="reviewed_public_asset"&&when(type){"image"->mime in imageAssetTypes&&processing=="image_normalized_metadata_removed";"video"->mime in videoAssetTypes&&processing=="original_video_metadata_may_remain";else->false}
}
internal val imageAssetTypes=setOf("image/jpeg","image/png","image/webp");internal val videoAssetTypes=setOf("video/mp4","video/webm")
internal fun maxAssetSize(m:String):Long=when(m){in imageAssetTypes->5L*1024*1024;in videoAssetTypes->50L*1024*1024;else->0}
@Serializable internal data class AuthorSpec(val specName:String="",val specValue:String="")
@Serializable internal data class ListingDraft(val form:SupplierFormsFormFields=SupplierFormsFormFields(),val tiers:List<SupplierFormsTierRow> = emptyList(),val variants:List<SupplierFormsVariantRow> = emptyList(),val media:List<ApprovedAsset> = emptyList(),val specifications:List<AuthorSpec> = emptyList()){
 private fun snapshot()=SupplierAddProductFormUiState(form=form,tierRows=tiers,variantRows=variants,imageRows=media.filter{it.type=="image"}.mapIndexed{i,r->SupplierFormsImageRow(i.toLong(),"","",r.mime,SupplierFormsImageStatus.READY,remoteUrl=r.url)})
 fun issues()=validateSupplierListingForm(snapshot()).also{out->
    if(specifications.size>48)out["specifications"]="limit"
    val names=mutableSetOf<String>();specifications.forEachIndexed{i,x->if(!names.add(java.text.Normalizer.normalize(x.specName.trim(),java.text.Normalizer.Form.NFKC).lowercase(java.util.Locale.ROOT)))out["specifications.$i.specName"]="duplicate";if(x.specName.trim().length !in 1..80)out["specifications.$i.specName"]="name";if(x.specValue.trim().length !in 1..500)out["specifications.$i.specValue"]="value"}
 }
 fun body(owner:String,supplier:String):JsonObject?{
    if(media.distinctBy{it.assetId}.size!=media.size||media.any{!it.valid(owner,supplier)}||issues().isNotEmpty())return null
    val p=buildSupplierListingPayload(snapshot());val base=authorWire.encodeToJsonElement(SupplierFormsCreatePayload.serializer(),p).jsonObject
    return buildJsonObject{base.forEach{(k,v)->put(k,v)};put("specifications",buildJsonArray{specifications.forEach{add(buildJsonObject{put("specName",it.specName.trim());put("specValue",it.specValue.trim())})}});put("videos",buildJsonArray{media.filter{it.type=="video"}.forEachIndexed{i,v->add(buildJsonObject{put("url",v.url);put("sortOrder",i)})}})}
 }
}
@Serializable internal data class ListingOriginal(val success:Boolean,val data:JsonObject,val ownerId:String?=null,val replayed:Boolean?=null,val filedAt:String?=null)
private fun atom(p:JsonObject,k:String)=p[k]?.jsonPrimitive?.contentOrNull
private fun normalized(e:JsonElement):String=when(e){is JsonObject->e.keys.sorted().joinToString(",","{","}"){JsonPrimitive(it).toString()+":"+normalized(e.getValue(it))};is JsonArray->e.joinToString(",","[","]"){normalized(it)};is JsonPrimitive->if(!e.isString&&e.doubleOrNull!=null)BigDecimal(e.content).stripTrailingZeros().toPlainString() else e.toString()}
private fun hash(data:String)=MessageDigest.getInstance("SHA-256").digest(data.toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
// Receipt fields persist across later edits. Omitted and explicit null optionals are the same on this read.
private fun originalShape(p:JsonObject):String=normalized(buildJsonObject{
 for(k in listOf("name","categoryId","description","brand","sku","unit","bundleSize","weightKg","moq","maxOrderQty","basePrice","currency","stockQuantity","stockAlertThreshold","isCustomizable","thumbnailUrl"))put(k,p[k]?:if(k=="isCustomizable")JsonPrimitive(false)else JsonNull)
 val specs=(p["specifications"] as? JsonArray).orEmpty().map{it.jsonObject};val sorted=if(specs.isNotEmpty()&&specs.all{it["sortOrder"]?.jsonPrimitive?.intOrNull!=null})specs.sortedBy{it.getValue("sortOrder").jsonPrimitive.int}else specs
 put("specifications",JsonArray(sorted.map{buildJsonObject{put("specName",it["specName"]?:JsonNull);put("specValue",it["specValue"]?:JsonNull)}}))
 for((field,keys) in mapOf("images" to listOf("imageUrl","sortOrder"),"videos" to listOf("url","sortOrder"),"variants" to listOf("variantName","variantValue","sku","stockQuantity","priceOverride"),"priceTiers" to listOf("minQty","maxQty","pricePerUnit"))){
  val rows=(p[field] as? JsonArray).orEmpty().map{it.jsonObject}.map{r->buildJsonObject{keys.forEach{k->put(k,r[k]?:if(field=="videos"&&k=="url")r["videoUrl"]?:JsonNull else JsonNull)}}}.sortedBy{normalized(it)}
  put(field,JsonArray(rows))
 }
})
internal fun authorTermsFingerprint(p:JsonObject)=hash(originalShape(p))
@Serializable internal data class ListingKey(val owner:String,val supplier:String,val key:String,val revision:String,val termsHash:String){
 fun valid()=authorId(owner)&&authorId(supplier)&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))&&authorRevision(revision)&&authorRevision(termsHash)
 fun matches(r:ListingOriginal)=runCatching{valid()&&r.success&&r.ownerId==owner&&r.replayed==true&&!r.filedAt.isNullOrBlank()&&authorId(atom(r.data,"id"))&&atom(r.data,"supplierId")==supplier&&r.data["isApproved"]?.jsonPrimitive?.booleanOrNull==false&&hash(originalShape(r.data))==termsHash&&
  listOf("variants","priceTiers","images","videos","specifications").all{k->val rows=(r.data[k]as? JsonArray)?:return@all false;val ids=rows.map{atom(it.jsonObject,"id")};ids.all(::authorId)&&ids.distinct()==ids}}.getOrDefault(false)
 companion object{fun from(p:AuthorPreview)=ListingKey(p.ownerId,p.supplier.id,UUID.randomUUID().toString(),p.reviewRevision,hash(originalShape(p.payload)))}
}
@Serializable internal data class AssetKey(val owner:String,val supplier:String,val key:String,val mime:String,val size:Long){
 fun valid()=authorId(owner)&&authorId(supplier)&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))&&size in 1..maxAssetSize(mime)
 fun matches(a:ApprovedAsset)=valid()&&a.valid(owner,supplier)&&a.mime==mime&&a.inputSizeBytes==size
}
internal interface ListingAuthorApi{
 @GET("api/supplier/products/review")suspend fun gate():Response<OwnerReply<AuthorGate>>
 @POST("api/supplier/products/review")suspend fun preview(@Body terms:JsonObject):Response<OwnerReply<AuthorPreview>>
 @POST("api/supplier/products/file")suspend fun file(@Header("Idempotency-Key")key:String,@Header("X-Listing-Review")review:String,@Body terms:JsonObject):Response<ListingOriginal>
 @GET("api/supplier/products/receipt")suspend fun original(@Header("Idempotency-Key")key:String):Response<ListingOriginal>
 @GET("api/categories")suspend fun categories():Response<SupplierFormsCategoriesEnvelope>
 @Multipart @POST("api/uploads/product-media/file")suspend fun upload(@Header("Idempotency-Key")key:String,@Header("X-Confirm-Public-Asset")yes:String,@Part file:MultipartBody.Part):Response<OwnerReply<ApprovedAsset>>
 @GET("api/uploads/product-media/receipt")suspend fun asset(@Header("Idempotency-Key")key:String):Response<OwnerReply<ApprovedAsset>>
}
