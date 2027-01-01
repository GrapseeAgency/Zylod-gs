package com.zylod.wholesale.ui.screens

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.selection.selectable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.discovery.*
import com.zylod.wholesale.ui.theme.zText
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.*
import coil.compose.AsyncImage
import androidx.compose.ui.layout.ContentScale

@Serializable internal data class PublicSupplierProfile(val id:String,val companyName:String,val verificationStatus:String?=null,
    val accountStatus:String?=null,val warehouseCity:String?=null,val warehouseDistrict:String?=null,val memberSince:String?=null,
    val productCount:Int?=null,val ratingCount:Int?=null,val ratingAvg:Double?=null,val publicShopEligibility:String?=null)
@Serializable internal data class SupplierCategoryFacet(val id:String,val slug:String,val path:String,val count:Int)
@Serializable internal data class SupplierCategoryWindow(val total:Int,val items:List<SupplierCategoryFacet>,val nextCursor:String?=null)
internal interface PublicSupplierCatalogApi {
    @GET("api/suppliers/{id}") suspend fun profile(@Path("id") id:String):Response<ApiEnvelope<PublicSupplierProfile>>
    @GET("api/suppliers/{id}/catalog-categories") suspend fun categories(@Path("id") id:String,@Query("q") query:String?,@Query("after") after:String?):Response<ApiEnvelope<SupplierCategoryWindow>>
    @GET("api/products") suspend fun products(@Query("supplierId") id:String,@Query("categoryId") categoryId:String?,@Query("category") categorySlug:String?,
        @Query("search") search:String?,@Query("sortBy") sort:String,@Query("sortOrder") order:String,@Query("page") page:Int,@Query("limit") limit:Int=12):Response<ApiEnvelope<List<JsonObject>>>
}
internal fun exactActiveSupplier(profile:PublicSupplierProfile?,id:String)=profile?.takeIf{it.id==id&&it.companyName.isNotBlank()&&when(it.publicShopEligibility){
    null->it.accountStatus=="active"
    "active_supplier_profile"->it.accountStatus==null||it.accountStatus=="active"
    else->false
}}
internal fun exactSupplierProduct(raw:JsonObject,id:String):DiscoveryProduct?{
    val supplier=(raw["supplier"]as?JsonObject)?.get("id")as?JsonPrimitive
    if(supplier?.contentOrNull!=id)return null
    return discoveryRow(raw,DiscoveryMode.EXPLORE)
}
internal fun knownSupplierFacet(f:SupplierCategoryFacet)=f.id.isNotBlank()&&f.slug.isNotBlank()&&f.path.isNotBlank()&&f.count>0
internal data class PublicSupplierState(val id:String="",val profile:PublicSupplierProfile?=null,val origin:String?=null,val loading:Boolean=false,val profileError:Boolean=false,
    val rows:List<DiscoveryProduct> = emptyList(),val page:Int=0,val pages:Int=0,val total:Int=0,val productsLoading:Boolean=false,val productsError:Boolean=false,
    val category:SupplierCategoryFacet?=null,val search:String="",val sort:String="createdAt",val order:String="desc",
    val categoryQuery:String="",val facets:List<SupplierCategoryFacet> = emptyList(),val facetCursor:String?=null,val facetsLoading:Boolean=false,val facetsError:Boolean=false)
internal class PublicSupplierViewModel(private val context:Context):ViewModel(){
    private val _state=MutableStateFlow(PublicSupplierState())
    val state=_state.asStateFlow()
    private var profileJob:Job?=null;private var productJob:Job?=null;private var facetJob:Job?=null
    private var generation=0;private var productGeneration=0;private var facetGeneration=0
    private fun client(base:String)=Retrofit.Builder().baseUrl(base.trimEnd('/')+"/").client(OkHttpClient.Builder().build())
        .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build().create(PublicSupplierCatalogApi::class.java)
    fun start(id:String,about:Boolean=false){
        profileJob?.cancel();productJob?.cancel();facetJob?.cancel();val attempt=++generation;++productGeneration;++facetGeneration
        val old=_state.value
        _state.value=if(old.id==id)old.copy(profile=null,origin=null,loading=id.isNotBlank(),profileError=false,rows=emptyList(),page=0,pages=0,total=0,productsLoading=false,facetsLoading=false)
            else PublicSupplierState(id=id,loading=id.isNotBlank())
        if(id.isBlank())return
        profileJob=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context).trimEnd('/')
                val result=client(base).profile(id)
                val profile=exactActiveSupplier(result.body()?.takeIf{result.isSuccessful&&it.success}?.data,id)?:error("profile unavailable")
                if(attempt!=generation)return@launch
                _state.update{it.copy(profile=profile,origin=base,loading=false)}
                if(!about){fetchProducts(false);findFacets("")}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==generation)_state.update{it.copy(profile=null,loading=false,profileError=true)}}
        }
    }
    fun apply(category:SupplierCategoryFacet?,sort:String,order:String){
        if(category!=null&&!knownSupplierFacet(category))return
        if(sort !in setOf("createdAt","basePrice")||order !in setOf("asc","desc"))return
        _state.update{it.copy(category=category,sort=sort,order=order)}
        fetchProducts(false)
    }
    fun search(value:String){
        _state.update{it.copy(search=value.trim().take(160))}
        fetchProducts(false)
    }
    fun fetchProducts(append:Boolean){
        val old=_state.value;val base=old.origin?:return
        if(old.profile==null||append&&(old.productsLoading||old.page>=old.pages))return
        productJob?.cancel();val attempt=++productGeneration;val scope=generation
        val target=if(append)old.page+1 else 1
        _state.update{it.copy(productsLoading=true,productsError=false,rows=if(append)it.rows else emptyList(),page=if(append)it.page else 0,pages=if(append)it.pages else 0)}
        productJob=viewModelScope.launch{
            try{
                if(ServerConfig.resolve(context).trimEnd('/')!=base){start(old.id);return@launch}
                val result=client(base).products(old.id,old.category?.id,old.category?.slug,old.search.takeIf(String::isNotBlank),old.sort,old.order,target)
                val body=result.body()?.takeIf{result.isSuccessful&&it.success&&validDiscoveryPage(it.pagination,target)}?:error("products unavailable")
                val raw=body.data?:error("missing products")
                val list=raw.mapNotNull{exactSupplierProduct(it,old.id)}
                if(list.size!=raw.size)error("supplier product identity")
                if(attempt==productGeneration&&scope==generation)_state.update{it.copy(rows=appendDistinct(if(append)it.rows else emptyList(),list){p->p.row.id},productsLoading=false,page=target,pages=body.pagination!!.totalPages,total=body.pagination!!.total)}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==productGeneration&&scope==generation)_state.update{it.copy(productsLoading=false,productsError=true)}}
        }
    }
    fun findFacets(query:String,append:Boolean=false){
        val old=_state.value;val base=old.origin?:return
        val q=query.trim().take(160);val cursor=if(append)old.facetCursor?:return else null
        if(append&&old.facetsLoading)return
        facetJob?.cancel();val attempt=++facetGeneration;val scope=generation
        _state.update{it.copy(categoryQuery=q,facets=if(append)it.facets else emptyList(),facetCursor=if(append)it.facetCursor else null,facetsLoading=true,facetsError=false)}
        facetJob=viewModelScope.launch{
            try{
                val result=client(base).categories(old.id,q.takeIf(String::isNotBlank),cursor)
                val data=result.body()?.takeIf{result.isSuccessful&&it.success}?.data?.takeIf{it.total>=it.items.size&&it.items.all(::knownSupplierFacet)&&(it.nextCursor==null||it.nextCursor!=cursor)}?:error("facets unavailable")
                if(attempt==facetGeneration&&scope==generation)_state.update{it.copy(facets=appendDistinct(it.facets,data.items){f->f.id},facetCursor=data.nextCursor,facetsLoading=false)}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==facetGeneration&&scope==generation)_state.update{it.copy(facetsLoading=false,facetsError=true)}}
        }
    }
}
@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun PublicSupplierCatalog(about:Boolean,supplierId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit){
    val context=LocalContext.current
    val vm:PublicSupplierViewModel=viewModel(key=if(about)"native-about-supplier"else "native-public-supplier-products"){PublicSupplierViewModel(context.applicationContext)}
    val s by vm.state.collectAsStateWithLifecycle()
    var filters by remember(supplierId){mutableStateOf(false)}
    var query by remember(supplierId){mutableStateOf("")}
    var categoryQuery by remember(supplierId){mutableStateOf("")}
    var draftCategory by remember(supplierId){mutableStateOf<SupplierCategoryFacet?>(null)}
    var draftOrder by remember(supplierId){mutableStateOf("desc")}
    var draftSort by remember(supplierId){mutableStateOf("createdAt")}
    LaunchedEffect(supplierId){vm.start(supplierId,about)}
    if(filters){
        AlertDialog(onDismissRequest={filters=false},title={Text(zText("সরবরাহকারীর ক্যাটাগরি","Supplier categories"))},text={
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
                OutlinedTextField(categoryQuery,{categoryQuery=it},label={Text(zText("ক্যাটাগরি খুঁজুন","Search categories"))},singleLine=true,modifier=Modifier.fillMaxWidth())
                TextButton({vm.findFacets(categoryQuery)},modifier=Modifier.heightIn(min=48.dp)){Text(zText("খুঁজুন","Search"))}
                LazyColumn(Modifier.heightIn(max=220.dp)){
                    item{Row(Modifier.fillMaxWidth().heightIn(min=48.dp).selectable(draftCategory==null,onClick={draftCategory=null},role=Role.RadioButton),verticalAlignment=Alignment.CenterVertically){RadioButton(draftCategory==null,null);Text(zText("সকল ক্যাটাগরি","All categories"))}}
                    items(s.facets,key={it.id}){f->Row(Modifier.fillMaxWidth().heightIn(min=48.dp).selectable(draftCategory?.id==f.id,onClick={draftCategory=f},role=Role.RadioButton),verticalAlignment=Alignment.CenterVertically){RadioButton(draftCategory?.id==f.id,null);Text(f.path+" · "+LocalZylodLanguage.current.digits(f.count.toString()))}}
                    if(s.facetsLoading)item{CircularProgressIndicator()}
                    if(s.facetsError)item{Text(zText("ক্যাটাগরি লোড হয়নি।","Categories could not load."));TextButton({vm.findFacets(s.categoryQuery,s.facetCursor!=null)}){Text(zText("আবার চেষ্টা","Retry"))}}
                    if(s.facetCursor!=null)item{TextButton({vm.findFacets(s.categoryQuery,true)},enabled=!s.facetsLoading){Text(zText("আরও দেখুন","More"))}}
                }
                Text(zText("পণ্য খোঁজার আগের প্রকাশিত ক্যাটাগরি সংখ্যা।","Category counts before product keyword search."))
                FilterChip(draftSort=="createdAt",{draftSort="createdAt";draftOrder="desc"},{Text(zText("নতুন","Newest"))},modifier=Modifier.heightIn(min=48.dp))
                FilterChip(draftSort=="basePrice",{draftSort="basePrice";draftOrder="asc"},{Text(zText("তালিকামূল্য কম","Listing price low"))},modifier=Modifier.heightIn(min=48.dp))
            }
        },confirmButton={TextButton({vm.apply(draftCategory,draftSort,draftOrder);filters=false}){Text(zText("নির্বাচন করুন","Apply"))}},dismissButton={TextButton({filters=false}){Text(zText("বাতিল","Cancel"))}})
    }
    Scaffold(topBar={TopAppBar(title={Text(if(about)zText("সরবরাহকারীর তথ্য","About supplier")else zText("সরবরাহকারীর পণ্য","Supplier products"),fontSize=18.sp,fontWeight=FontWeight.Bold)},navigationIcon={
        if(onBack!=null)IconButton(onClick=onBack){Icon(Icons.AutoMirrored.Outlined.ArrowBack,zText("ফিরে যান","Back"))}
    })}){padding->
        val profile=s.profile
        LazyColumn(Modifier.fillMaxSize().padding(padding),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            when{
                supplierId.isBlank()->item{Text(zText("দোকানের তথ্য দেখতে সরবরাহকারী বাছুন।","Choose a supplier."));Button({openPage("wholesale-catalog","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("ক্যাটালগ দেখুন","Browse catalog"))}}
                s.id!=supplierId||s.loading->item{CircularProgressIndicator()}
                profile==null->item{Text(zText("সরবরাহকারীর তথ্য পাওয়া যায়নি।","Supplier is unavailable."));Button({vm.start(supplierId,about)},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("আবার চেষ্টা","Retry"))}}
                else->{
                    item{
                        Surface(shape=RoundedCornerShape(14.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()){
                            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                                Text(profile.companyName,fontSize=20.sp,fontWeight=FontWeight.Bold)
                                Text(listOfNotNull(profile.warehouseCity?.takeIf(String::isNotBlank),profile.warehouseDistrict?.takeIf(String::isNotBlank)).distinct().joinToString(", ").ifBlank{zText("অবস্থান লেখা নেই","No location recorded")})
                                Text(zText("নথিভুক্ত যাচাই অবস্থা: ","Recorded verification status: ")+when(profile.verificationStatus){"approved"->zText("অনুমোদিত","Approved");"verified"->zText("যাচাইকৃত","Verified");"pending","under_review"->zText("পর্যালোচনাধীন","Under review");"rejected"->zText("অনুমোদিত নয়","Not approved");else->zText("অজানা","Unknown")})
                                profile.productCount?.let{Text(zText("প্রকাশিত পণ্য: ","Published products: ")+LocalZylodLanguage.current.digits(it.toString()))}
                                if((profile.ratingCount?:0)>0)Text(zText("রেটিং: ","Rating: ")+LocalZylodLanguage.current.digits(profile.ratingAvg?.toString().orEmpty())+" · "+LocalZylodLanguage.current.digits(profile.ratingCount.toString()))
                            }
                        }
                    }
                    if(about){
                        item{Text(zText("ব্যবসা","Business")+": "+profile.companyName)}
                        item{Text(zText("সদস্যপদ","Member since")+": "+(profile.memberSince?.take(10)?.let{LocalZylodLanguage.current.digits(it)}?:zText("তথ্য নেই","Not available")))}
                        item{Button({openPage("seller-storefront","supplierId="+Uri.encode(profile.id))},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("দোকান দেখুন","View store"))}}
                        item{OutlinedButton({openPage("supplier-products","supplierId="+Uri.encode(profile.id))},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("সরবরাহকারীর পণ্য","Supplier products"))}}
                    }else{
                        item{OutlinedButton({openPage("about-store","supplierId="+Uri.encode(profile.id))},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("সরবরাহকারীর তথ্য","About supplier"))}}
                        item{OutlinedTextField(query,{query=it},label={Text(zText("এই দোকানের পণ্য খুঁজুন","Search this supplier"))},singleLine=true,modifier=Modifier.fillMaxWidth());TextButton({vm.search(query)},modifier=Modifier.heightIn(min=48.dp)){Text(zText("খুঁজুন","Search"))}}
                        item{OutlinedButton({draftCategory=s.category;draftSort=s.sort;draftOrder=s.order;filters=true},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(s.category?.path?:zText("সকল ক্যাটাগরি · সাজান","All categories · Sort"))}}
                        if(s.productsLoading&&s.rows.isEmpty())item{CircularProgressIndicator()}
                        if(s.productsError)item{Text(zText("পণ্য লোড হয়নি।","Products failed to load."));TextButton({vm.fetchProducts(s.page>0)}){Text(zText("আবার চেষ্টা","Retry"))}}
                        if(s.rows.isEmpty()&&!s.productsLoading&&!s.productsError)item{Text(zText("এই নির্বাচনে প্রকাশিত পণ্য নেই।","No published products match."))}
                        items(s.rows,key={it.row.id}){row->PublicSupplierProductRow(row,s.origin,openPage)}
                        if(s.page<s.pages)item{OutlinedButton({vm.fetchProducts(true)},enabled=!s.productsLoading,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(s.productsLoading)zText("লোড হচ্ছে…","Loading…")else zText("আরও পণ্য","More products"))}}
                    }
                }
            }
        }
    }
}
@Composable internal fun PublicSupplierProductRow(row:DiscoveryProduct,origin:String?,openPage:(String,String)->Unit){
    val lang=LocalZylodLanguage.current
    val q="productId="+Uri.encode(row.row.id)+(row.optionMatch?.variantId?.let{"&variantId="+Uri.encode(it)}?:"")
    Surface(shape=RoundedCornerShape(14.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                val img=row.row.firstImage?.let{if(it.startsWith("https://")||it.startsWith("http://"))it else origin?.trimEnd('/')+"/"+it.trimStart('/')}
                AsyncImage(img,null,Modifier.size(68.dp),contentScale=ContentScale.Fit)
                Column(Modifier.weight(1f)){
                    Text(row.row.name,fontWeight=FontWeight.Bold)
                    val a=row.offer
                    Text(if(a.currency=="BDT"&&a.price!=null) (if(a.from)zText("থেকে ","From ")else "")+lang.digits("৳"+java.math.BigDecimal.valueOf(a.price).stripTrailingZeros().toPlainString())+" / "+a.orderUnit.orEmpty() else zText("মূল্য যাচাই করুন","Review price"))
                    Text(zText("ন্যূনতম: ","Minimum: ")+(a.minimumQuantity?.let{lang.digits(it)+" "+a.orderUnit.orEmpty()}?:zText("তথ্য নেই","Unknown")))
                    a.packQuantity?.let{Text(zText("প্রতি প্যাক: ","Per bundle: ")+lang.digits(it)+" "+a.baseUnit.orEmpty())}
                    row.optionMatch?.variantName?.let{Text(it+" · "+row.optionMatch?.variantValue.orEmpty())}
                }
            }
            OutlinedButton({openPage("product-detail",q)},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পণ্য দেখুন","View product"))}
            TextButton({openPage("bulk-pricing",q)},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পরিমাণভিত্তিক মূল্য","Bulk pricing"))}
        }
    }
}
