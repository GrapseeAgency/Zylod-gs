package com.zylod.wholesale.ui.logistics

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.GET
import retrofit2.http.Query

/** A public ship-from address is not a staffed pickup point or stock entitlement. */
@Serializable internal data class PublicFacility(val id:String,val name:String,val supplierId:String,val companyName:String,
    val district:String,val city:String,val addressLine1:String,val addressLine2:String?=null,val verificationStatus:String){
    fun valid()=listOf(id,supplierId,companyName,name).all{it.isNotBlank()}&&verificationStatus=="approved"
    fun address()=listOfNotNull(addressLine1,addressLine2,city,district).map(String::trim).filter(String::isNotEmpty).distinct().joinToString(", ")
}
@Serializable internal data class FacilityCursor(val limit:Int,val hasMore:Boolean,val nextCursor:String?=null)
@Serializable internal data class PublicFacilityPage(val success:Boolean,val data:List<PublicFacility>,val count:Int,val total:Int,
    val districts:List<String>,val allDistrictTotal:Int,val pagination:FacilityCursor,
    val locationReservationsEnabled:Boolean,val locationInventoryTracked:Boolean){
    fun valid(district:String?,cursor:String?,limit:Int)=success&& !locationReservationsEnabled&& !locationInventoryTracked&&
        count==data.size&&count in 0..limit&&total>=count&&allDistrictTotal>=total&&pagination.limit==limit&&
        districts.distinct()==districts&&data.all{it.valid()&&(district==null||it.district==district)}&&
        data.map{it.id}.distinct().size==data.size&&
        (if(pagination.hasMore)count==limit&&!pagination.nextCursor.isNullOrBlank()&&pagination.nextCursor!=cursor&&pagination.nextCursor==data.lastOrNull()?.id else pagination.nextCursor==null)
}
internal interface PublicWarehouseApi{
    @GET("api/warehouses") suspend fun page(@Query("q") query:String?,@Query("district") district:String?,
        @Query("cursor") cursor:String?,@Query("limit") limit:Int):Response<PublicFacilityPage>
}
private val warehouseJson=Json{ignoreUnknownKeys=true}
internal fun publicWarehouseApi(base:String):PublicWarehouseApi=Retrofit.Builder().baseUrl(base.trimEnd('/')+"/")
    .client(OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).build())
    .addConverterFactory(warehouseJson.asConverterFactory("application/json".toMediaType())).build().create(PublicWarehouseApi::class.java)

internal data class FacilitySlice(val from:String?,val row:PublicFacility)
internal data class FacilityShelf(val rows:List<FacilitySlice> = emptyList(),val districts:List<String> = emptyList(),val total:Int=0,
    val all:Int=0,val next:String?=null){
    /** Never reinterpret a deleted anchor as page one, or merge two editions under one ID. */
    fun add(page:PublicFacilityPage,district:String?,from:String?,limit:Int):FacilityShelf?{
        if(!page.valid(district,from,limit)||from!=null&&from!=next)return null
        val old=if(from==null)emptyList()else rows
        if(old.isNotEmpty()&&page.data.any{r->old.any{it.row.id==r.id}})return null
        return FacilityShelf(old+page.data.map{FacilitySlice(from,it)},page.districts.filter(String::isNotBlank),page.total,page.allDistrictTotal,page.pagination.nextCursor)
    }
}
