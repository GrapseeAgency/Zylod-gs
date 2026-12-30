package com.zylod.wholesale.ui.screens

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.layout.ContentScale
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.theme.zText
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.*
import coil.compose.AsyncImage

data object SimilarProductsPageMeta : NativePageMeta() {
    override val pageId = "similar-products"
    override val title = "অনুরূপ পণ্য"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint = "api/products/{id}/similar"
    override val summary = "Other published category listings; same purchase unit and pack comparison, never an invented match score."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("product-detail","Product detail"),NativePageLink("compare-products","Compare products"))
}
@Serializable internal data class SimilarCategory(val name:String?=null,val slug:String?=null,val id:String?=null)
@Serializable internal data class SimilarSource(val id:String,val name:String,val categoryId:String,val currency:String,val unit:String,val bundleSize:Double?=null,
    val moq:Double,val category:SimilarCategory?=null,val basisKnown:Boolean)
@Serializable internal data class SimilarPurchaseTerms(val available:Boolean,val min:Double?=null,val max:Double?=null,val goods:Double?=null)
@Serializable internal data class SimilarListing(val id:String,val name:String,val currency:String,val unit:String,val bundleSize:Double?=null,
    val moq:Double,val requiresVariant:Boolean,val basisMatch:String,val purchaseTerms:SimilarPurchaseTerms?=null,val category:SimilarCategory?=null,val image:String?=null,val thumbnailUrl:String?=null)
@Serializable internal data class SimilarWindow(val currentProduct:SimilarSource,val similarProducts:List<SimilarListing>,
    val categoryTotal:Int,val sameBasisTotal:Int?=null,val total:Int,val hasMore:Boolean,val nextCursor:String?=null)
internal interface NativeSimilarApi{
    @GET("api/products/{id}/similar") suspend fun alternatives(@Path("id") id:String,@Query("basis") basis:String,@Query("limit") limit:Int=12,@Query("cursor") cursor:String?=null):Response<ApiEnvelope<SimilarWindow>>
}
internal fun exactSimilarWindow(window:SimilarWindow?,id:String,same:Boolean,previousCursor:String?):SimilarWindow?=window?.takeIf{w->
    w.currentProduct.id==id&&w.total>=w.similarProducts.size&&w.categoryTotal>=w.total&&
        (!same||w.currentProduct.basisKnown&&w.sameBasisTotal==w.total)&&(!w.hasMore||!w.nextCursor.isNullOrBlank()&&w.nextCursor!=previousCursor)&&
        w.similarProducts.all{it.id.isNotBlank()&&it.id!=id&&it.category?.id==w.currentProduct.categoryId&&
            (!same||it.basisMatch=="same_unit_pack_currency")}&&w.similarProducts.distinctBy{it.id}.size==w.similarProducts.size
}
internal fun similarPrice(row:SimilarListing):Pair<Double,Double>?{
    val t=row.purchaseTerms?:return null
    val low=t.min?:return null;val high=t.max?:return null
    return (low to high).takeIf{t.available&&row.currency=="BDT"&&row.unit.isNotBlank()&&row.moq.isFinite()&&row.moq>0&&
       (row.bundleSize==null||row.bundleSize==1.0||row.bundleSize.isFinite()&&row.bundleSize>1)&&low.isFinite()&&low>0&&high.isFinite()&&high>=low}
}
internal data class SimilarState(val id:String="",val source:SimilarSource?=null,val origin:String?=null,val rows:List<SimilarListing> = emptyList(),val same:Boolean=false,
    val total:Int=0,val next:String?=null,val loading:Boolean=false,val error:Boolean=false,val changed:Boolean=false)
internal class NativeSimilarViewModel(private val context:Context):ViewModel(){
    private val _state=MutableStateFlow(SimilarState());val state=_state.asStateFlow()
    private var job:Job?=null;private var generation=0
    fun start(id:String){_state.value=SimilarState(id=id);if(id.isNotBlank())fetch(false,false)}
    fun selectSame(same:Boolean){fetch(false,same)}
    fun more(){val s=_state.value;if(s.next!=null&&!s.loading)fetch(true,s.same)}
    fun retry(){val s=_state.value;if(s.changed||s.rows.isEmpty())fetch(false,s.same)else more()}
    private fun fetch(append:Boolean,same:Boolean){
        val old=_state.value;if(old.id.isBlank()||same&&old.source?.basisKnown==false)return
        val cursor=if(append)old.next?:return else null
        job?.cancel();val attempt=++generation
        _state.update{it.copy(same=same,loading=true,error=false,changed=false,rows=if(append)it.rows else emptyList(),next=if(append)it.next else null)}
        job=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context).trimEnd('/')
                if(append&&old.origin!=base){_state.update{it.copy(loading=false,error=true,changed=true)};return@launch}
                val api=Retrofit.Builder().baseUrl(base+"/").client(OkHttpClient.Builder().build()).addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build().create(NativeSimilarApi::class.java)
                val response=api.alternatives(old.id,if(same)"same"else "all",cursor=cursor)
                if(response.code()==409&&append){if(attempt==generation)_state.update{it.copy(loading=false,error=true,changed=true)};return@launch}
                val window=exactSimilarWindow(response.body()?.takeIf{response.isSuccessful&&it.success}?.data,old.id,same,cursor)?:error("invalid alternatives")
                if(attempt==generation)_state.update{it.copy(source=window.currentProduct,origin=base,rows=((if(append)it.rows else emptyList())+window.similarProducts).distinctBy{p->p.id},total=window.total,next=window.nextCursor.takeIf{window.hasMore},loading=false)}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==generation)_state.update{it.copy(loading=false,error=true)}}
        }
    }
}
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun SimilarProductsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val context=LocalContext.current
    val vm:NativeSimilarViewModel=viewModel(key="native-similar-alternatives"){NativeSimilarViewModel(context.applicationContext)}
    val s by vm.state.collectAsStateWithLifecycle()
    val id=RouteQueryHelper.queryParam(query,"productId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
    var selectedId by remember(id){mutableStateOf<String?>(null)}
    LaunchedEffect(id){vm.start(id)}
    val selected=s.rows.singleOrNull{it.id==selectedId}
    val src=s.source
    if(selected!=null&&src!=null)AlertDialog(onDismissRequest={selectedId=null},title={Text(zText("মিল এবং পার্থক্য","Similarities and differences"))},text={
        Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(src.name,fontWeight=FontWeight.Bold);Text(selected.name,fontWeight=FontWeight.Bold)
            Text(zText("একই ক্যাটাগরি; মাপ, উপাদান ও গুণমান সমান হওয়ার নিশ্চয়তা নয়।","Same category is not proof of identical measurements, material or quality."))
            Text(basisLabel(selected.basisMatch))
            Text(zText("মূল্য ও স্টক পৃথক পণ্যে যাচাই করুন।","Review price and stock on each listing."))
        }
    },confirmButton={TextButton({selectedId=null;openPage("compare-products","productIds="+Uri.encode(src.id+","+selected.id))}){Text(zText("তুলনা খুলুন","Compare products"))}},dismissButton={TextButton({selectedId=null}){Text(zText("ফিরে যান","Back"))}})
    Scaffold(topBar={TopAppBar(title={Text(zText("অনুরূপ পণ্য","Similar products"),fontSize=18.sp,fontWeight=FontWeight.Bold)},navigationIcon={
        if(onBack!=null)IconButton(onClick=onBack){Icon(Icons.AutoMirrored.Outlined.ArrowBack,zText("ফিরে যান","Back"))}
    })}){padding->
        LazyVerticalGrid(columns=GridCells.Adaptive(150.dp),modifier=Modifier.fillMaxSize().padding(padding),contentPadding=PaddingValues(14.dp),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            when{
                id.isBlank()->item(span={GridItemSpan(maxLineSpan)}){Column{Text(zText("অনুরূপ পণ্য দেখতে একটি পণ্য বাছুন।","Choose a product for alternatives."));Button({openPage("all-products","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পণ্য দেখুন","Browse products"))}}}
                s.id!=id||s.loading&&s.source==null->item(span={GridItemSpan(maxLineSpan)}){CircularProgressIndicator()}
                s.source==null->item(span={GridItemSpan(maxLineSpan)}){Column{Text(zText("অনুরূপ পণ্য লোড হয়নি।","Alternatives unavailable."));Button(vm::retry,Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("আবার চেষ্টা","Retry"))}}}
                else->{
                    item(span={GridItemSpan(maxLineSpan)}){Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
                        Text(s.source?.name.orEmpty(),fontSize=20.sp,fontWeight=FontWeight.Bold)
                        Text(s.source?.category?.name.orEmpty())
                        Text(zText("একই ক্যাটাগরির প্রকাশিত বিকল্প; একই মূল্য বা গুণমানের দাবি নয়।","Published alternatives in the same category, not equal price or quality."))
                        FlowFilter(s.same,s.source?.basisKnown==true,vm::selectSame)
                    }}
                    if(s.error)item(span={GridItemSpan(maxLineSpan)}){Column{Text(if(s.changed)zText("তুলনার ভিত্তি বদলেছে। নতুন করে তালিকা দেখুন।","Comparison basis changed. Restart list.")else zText("লোড হয়নি। আগের ফল রাখা হয়েছে।","Load failed. Earlier results retained."));TextButton(vm::retry){Text(zText("আবার চেষ্টা","Retry"))}}}
                    if(s.rows.isEmpty()&&!s.loading&&!s.error)item(span={GridItemSpan(maxLineSpan)}){Text(zText("এই নির্বাচনে অনুরূপ পণ্য নেই।","No alternatives match this selection."))}
                    items(s.rows,key={it.id}){row->SimilarCard(row,s.origin,{openPage("product-detail","productId="+Uri.encode(row.id))},{selectedId=row.id})}
                    if(s.next!=null)item(span={GridItemSpan(maxLineSpan)}){OutlinedButton(vm::more,enabled=!s.loading&&!s.changed,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(s.loading)zText("লোড হচ্ছে…","Loading…")else zText("আরও দেখুন","More alternatives"))}}
                }
            }
        }
    }
}
@Composable private fun FlowFilter(same:Boolean,known:Boolean,onSelect:(Boolean)->Unit){
    Column(verticalArrangement=Arrangement.spacedBy(4.dp)){
        FilterChip(!same,{onSelect(false)},{Text(zText("একই ক্যাটাগরি","Same category"))},modifier=Modifier.heightIn(min=48.dp))
        FilterChip(same,{onSelect(true)},{Text(zText("একই একক, প্যাক ও মুদ্রা","Same unit, pack and currency"))},enabled=known,modifier=Modifier.heightIn(min=48.dp))
        if(!known)Text(zText("মূল পণ্যের ক্রয় একক নিশ্চিত নয়।","Source purchase basis is unknown."))
    }
}
@Composable private fun basisLabel(match:String)=when(match){
    "same_unit_pack_currency"->zText("একই ক্রয় একক ও প্যাক","Same purchase basis")
    "different_unit_pack_currency"->zText("ক্রয় একক, প্যাক বা মুদ্রা ভিন্ন","Different purchase basis")
    else->zText("ক্রয় ভিত্তি অজানা","Purchase basis unknown")
}
@Composable private fun SimilarCard(row:SimilarListing,origin:String?,open:()->Unit,details:()->Unit){
    val lang=LocalZylodLanguage.current
    val range=similarPrice(row)
    val img=(row.image?:row.thumbnailUrl)?.let{if(it.startsWith("https://")||it.startsWith("http://"))it else origin?.trimEnd('/')+"/"+it.trimStart('/')}
    Surface(shape=RoundedCornerShape(14.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            AsyncImage(img,null,Modifier.fillMaxWidth().height(100.dp),contentScale=ContentScale.Fit)
            Text(row.name,fontWeight=FontWeight.Bold)
            Text(basisLabel(row.basisMatch))
            val unit=if((row.bundleSize?:0.0)>1)"bundle"else row.unit
            if(range!=null){
                val amount=lang.digits("৳"+exactQuantityText(range.first)+(if(range.first!=range.second)"–"+exactQuantityText(range.second)else ""))
                Text(amount+" / "+unit,fontWeight=FontWeight.Bold)
                if(row.requiresVariant)Text(zText("পছন্দের ভ্যারিয়েন্টের মূল্য যাচাই করুন।","Review selected variant pricing."))
            }else Text(zText("মূল্য যাচাই করুন","Review price"))
            Text(zText("ন্যূনতম: ","Minimum: ")+lang.digits(exactQuantityText(row.moq))+" "+unit)
            row.bundleSize?.takeIf{it>1}?.let{Text(zText("প্রতি প্যাক: ","Per bundle: ")+lang.digits(exactQuantityText(it))+" "+row.unit)}
            OutlinedButton(open,Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পণ্য দেখুন","View product"))}
            TextButton(details,Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("মিল ও পার্থক্য","Differences"))}
        }
    }
}
