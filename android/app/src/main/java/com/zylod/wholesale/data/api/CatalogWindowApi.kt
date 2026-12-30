package com.zylod.wholesale.data.api
import retrofit2.http.GET
import retrofit2.http.QueryMap

/** Public 022/023 page window; only validated catalog parameter names are emitted by its owner. */
interface CatalogWindowApi {
    @GET("api/products") suspend fun products(@QueryMap params:Map<String,String>):ApiEnvelope<List<ProductDto>>
}
