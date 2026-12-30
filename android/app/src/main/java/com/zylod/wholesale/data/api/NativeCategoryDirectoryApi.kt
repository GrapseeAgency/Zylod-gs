package com.zylod.wholesale.data.api
import kotlinx.serialization.Serializable
import retrofit2.http.GET

@Serializable data class NativeDirectorySource(val snapshot:String?=null,val counts:String?=null)
@Serializable data class NativeDirectoryEnvelope(val success:Boolean=false,val data:List<CategoryDto>?=null,val meta:NativeDirectorySource?=null)
interface NativeCategoryDirectoryApi{
    @GET("api/categories") suspend fun directory():NativeDirectoryEnvelope
}
