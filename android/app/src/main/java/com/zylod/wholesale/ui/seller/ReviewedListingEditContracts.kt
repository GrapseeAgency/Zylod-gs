package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.profile.OwnerReply
import com.zylod.wholesale.ui.suppliercore.*
import com.zylod.wholesale.data.api.SupplierFormsCategoriesEnvelope
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.util.UUID

internal fun JsonObject.word(k:String)=(this[k] as? JsonPrimitive)?.contentOrNull
internal fun JsonObject.entriesFor(k:String):List<JsonObject>?=(this[k] as? JsonArray)?.map{it.jsonObject}
internal fun JsonObject.bit(k:String)=(this[k] as? JsonPrimitive)?.booleanOrNull
@Serializable internal data class EditCurrent(val ownerId:String,val supplier:AuthorStore,val product:JsonObject){
 fun ok(owner:String,id:String)=runCatching{owner==ownerId&&supplier.valid()&&product.word("id")==id&&product.word("supplierId")==supplier.id&&product.word("currency")=="BDT"&&
    product.word("updatedAt")?.isNotBlank()==true&&product.getValue("inventoryRevision").jsonPrimitive.int>=0&&product.bit("isActive")!=null&&product.bit("isApproved")!=null&&
    listOf("variants","priceTiers","specifications","images","videos").all{k->val rows=product.entriesFor(k)?:return@all false;val ids=rows.map{it.word("id")};ids.all(::authorId)&&ids.distinct().size==ids.size&&rows.all{it.word("productId")==id}}}.getOrDefault(false)
}
@Serializable internal data class EditOption(val id:String?=null,val value:SupplierFormsVariantRow=SupplierFormsVariantRow())
@Serializable internal data class EditBand(val id:String?=null,val value:SupplierFormsTierRow=SupplierFormsTierRow())
@Serializable internal data class EditSpec(val id:String?=null,val value:AuthorSpec=AuthorSpec())
@Serializable internal data class EditTerms(val form:SupplierFormsFormFields,val options:List<EditOption>,val bands:List<EditBand>,val specs:List<EditSpec>,val photos:List<String>,val videos:List<String>){
 private fun draft()=ListingDraft(form,bands.map{it.value},options.map{it.value},specifications=specs.map{it.value})
 fun issues()=draft().issues()
 fun body(c:EditCurrent):JsonObject?=runCatching{
    val p=c.product;require(c.ok(c.ownerId,p.word("id")!!))
    val d=draft().body(c.ownerId,c.supplier.id)?:return null
    fun legit(k:String,ids:List<String?>){val existing=p.entriesFor(k)!!.map{it.word("id")};val take=ids.filterNotNull();require(take.distinct().size==take.size&&take.all{it in existing})}
    legit("variants",options.map{it.id});legit("priceTiers",bands.map{it.id});legit("specifications",specs.map{it.id});legit("images",photos);legit("videos",videos)
    // An existing row must be explicitly removed, never silently dropped by an empty editor.
    require(d.getValue("variants").jsonArray.size==options.size&&d.getValue("priceTiers").jsonArray.size==bands.size)
    fun withIds(k:String,ids:List<String?>)=JsonArray(d.getValue(k).jsonArray.mapIndexed{i,x->val id=ids[i];if(id==null)x else JsonObject(x.jsonObject+("id" to JsonPrimitive(id)))})
    fun media(k:String,ids:List<String>,urlField:String,inputField:String)=JsonArray(ids.mapIndexed{i,id->
       val f=p.entriesFor(k)!!.single{it.word("id")==id};buildJsonObject{put(inputField,requireNotNull(f.word(urlField)).also{require(it.isNotBlank())});put("sortOrder",i);if(k=="videos")f.word("title")?.let{put("title",it)}}})
    val images=media("images",photos,"imageUrl","imageUrl");val currentPhotos=p.entriesFor("images")!!.mapNotNull{it.word("id")}
    JsonObject(d.toMutableMap().apply{
       put("expectedUpdatedAt",p.getValue("updatedAt"));put("expectedInventoryRevision",p.getValue("inventoryRevision"));put("isActive",p.getValue("isActive"))
       put("variants",withIds("variants",options.map{it.id}));put("priceTiers",withIds("priceTiers",bands.map{it.id}));put("specifications",withIds("specifications",specs.map{it.id}))
       put("images",images);put("videos",media("videos",videos,"videoUrl","url"))
       put("thumbnailUrl",if(photos==currentPhotos)p["thumbnailUrl"]?:JsonNull else images.firstOrNull()?.jsonObject?.get("imageUrl")?:JsonNull)
    })
 }.getOrNull()
 companion object{fun from(c:EditCurrent):EditTerms?=runCatching{
    val p=c.product;require(c.ok(c.ownerId,p.word("id")!!));fun q(k:String)=p.word(k).orEmpty()
    val f=SupplierFormsFormFields(name=q("name"),categoryId=q("categoryId"),categoryLabel=(p["category"]as?JsonObject)?.word("name").orEmpty(),brand=q("brand"),sku=q("sku"),description=q("description"),unit=q("unit"),bundleSize=q("bundleSize"),weightKg=q("weightKg"),moq=q("moq"),maxOrderQty=q("maxOrderQty"),basePrice=q("basePrice"),stockQuantity=q("stockQuantity"),stockAlertThreshold=q("stockAlertThreshold"),isCustomizable=p.bit("isCustomizable")==true)
    EditTerms(f,p.entriesFor("variants")!!.map{v->EditOption(v.word("id"),SupplierFormsVariantRow(v.word("variantName").orEmpty(),v.word("variantValue").orEmpty(),v.word("sku").orEmpty(),v.word("stockQuantity").orEmpty(),v.word("priceOverride").orEmpty()))},
    p.entriesFor("priceTiers")!!.map{r->EditBand(r.word("id"),SupplierFormsTierRow(r.word("minQty").orEmpty(),r.word("maxQty").orEmpty(),r.word("pricePerUnit").orEmpty()))},
    p.entriesFor("specifications")!!.map{r->EditSpec(r.word("id"),AuthorSpec(r.word("specName").orEmpty(),r.word("specValue").orEmpty()))},p.entriesFor("images")!!.map{it.word("id")!!},p.entriesFor("videos")!!.map{it.word("id")!!})
 }.getOrNull()}
}
@Serializable internal data class EditChange(val existingId:String?,val proposed:JsonObject)
@Serializable internal data class SpecDelta(val mode:String,val changes:List<EditChange>,val removedIds:List<String>)
@Serializable internal data class EditPreview(val ownerId:String,val supplier:AuthorStore,val productId:String,val categoryPath:List<AuthorCategory>,val expectedInventoryRevision:Int,val expectedUpdatedAt:String,val currentPublished:Boolean,val historicalOrdersChanged:Boolean,val proposed:JsonObject,val tierChanges:List<EditChange>,val removedTierIds:List<String>,val variantChanges:List<EditChange>,val removedVariantIds:List<String>,val specificationChanges:SpecDelta,val reviewRevision:String){
 fun ok(c:EditCurrent,b:JsonObject):Boolean=runCatching{
    val p=c.product;require(c.ok(ownerId,productId)&&c.supplier==supplier&&reviewRevision.matches(Regex("[a-f0-9]{64}"))&&!historicalOrdersChanged&&expectedInventoryRevision.toString()==p.word("inventoryRevision")&&expectedUpdatedAt==p.word("updatedAt")&&currentPublished==(p.bit("isActive")==true&&p.bit("isApproved")==true))
    require(categoryPath.last().id==b.word("categoryId")&&categoryPath.withIndex().all{(i,x)->authorId(x.id)&&x.name.isNotBlank()&&x.parentId==categoryPath.getOrNull(i-1)?.id}&&categoryPath.distinctBy{it.id}.size==categoryPath.size)
    val noTierIds=JsonObject(b+("priceTiers" to JsonArray(b.getValue("priceTiers").jsonArray.map{JsonObject(it.jsonObject-"id")})))
    require(authorSameFields(noTierIds,proposed)&&authorSameFields(proposed,noTierIds))
    fun checkIds(k:String,changes:List<EditChange>,removed:List<String>){
       val ids=b.entriesFor(k)!!.map{it.word("id")};require(ids==changes.map{it.existingId});val old=p.entriesFor(k)!!.map{it.word("id")!!}
       require(removed.sorted()==(old-ids.filterNotNull().toSet()).sorted())
    }
    checkIds("priceTiers",tierChanges,removedTierIds);checkIds("variants",variantChanges,removedVariantIds)
    require(specificationChanges.mode=="replace_reviewed");checkIds("specifications",specificationChanges.changes,specificationChanges.removedIds);true
 }.getOrDefault(false)
}
@Serializable internal data class EditOriginal(val ownerId:String,val supplierProfileId:String,val productId:String,val reviewRevision:String,val recordedAt:String,val product:JsonObject,val historicalOrdersChanged:Boolean)
@Serializable internal data class EditKey(val owner:String,val supplier:String,val productId:String,val key:String,val revision:String,val termsHash:String,val active:Boolean,val retainedVariants:List<String>,val retainedTiers:List<String>,val retainedSpecs:List<String>,val removed:List<String>){
 fun valid()=listOf(owner,supplier,productId).all(::authorId)&&key.matches(Regex("[a-zA-Z0-9_-]{16,100}"))&&listOf(revision,termsHash).all{it.matches(Regex("[a-f0-9]{64}"))}
 fun matches(r:EditOriginal):Boolean=runCatching{
    val p=r.product;val vs=p.entriesFor("variants")!!.map{it.word("id")!!};val ts=p.entriesFor("priceTiers")!!.map{it.word("id")!!};val ss=p.entriesFor("specifications")!!.map{it.word("id")!!}
    valid()&&r.ownerId==owner&&r.supplierProfileId==supplier&&r.productId==productId&&r.reviewRevision==revision&&!r.historicalOrdersChanged&&r.recordedAt.isNotBlank()&&p.word("id")==productId&&p.word("supplierId")==supplier&&p.bit("isActive")==active&&authorTermsFingerprint(p)==termsHash&&vs.containsAll(retainedVariants)&&ts.containsAll(retainedTiers)&&ss.containsAll(retainedSpecs)&&(vs+ts+ss).none{it in removed}
 }.getOrDefault(false)
 companion object{fun from(v:EditPreview)=EditKey(v.ownerId,v.supplier.id,v.productId,UUID.randomUUID().toString(),v.reviewRevision,authorTermsFingerprint(v.proposed),v.proposed.bit("isActive")!!,v.variantChanges.mapNotNull{it.existingId},v.tierChanges.mapNotNull{it.existingId},v.specificationChanges.changes.mapNotNull{it.existingId},v.removedVariantIds+v.removedTierIds+v.specificationChanges.removedIds)}
}
internal interface ListingEditApi{
 @GET("api/supplier/products/{id}/reviewed")suspend fun current(@Path("id")id:String):Response<OwnerReply<EditCurrent>>
 @POST("api/supplier/products/{id}/reviewed")suspend fun preview(@Path("id")id:String,@Body data:JsonObject):Response<OwnerReply<EditPreview>>
 @PATCH("api/supplier/products/{id}/reviewed")suspend fun file(@Path("id")id:String,@Header("Idempotency-Key")key:String,@Header("X-Listing-Review")revision:String,@Body data:JsonObject):Response<OwnerReply<JsonObject>>
 @GET("api/supplier/products/{id}/reviewed/receipt")suspend fun original(@Path("id")id:String,@Header("Idempotency-Key")key:String):Response<OwnerReply<EditOriginal>>
 @GET("api/categories")suspend fun categories():Response<SupplierFormsCategoriesEnvelope>
}
