package com.zylod.wholesale.ui.screens

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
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
import retrofit2.http.GET
import retrofit2.http.Query

data object SizeGuidePageMeta : NativePageMeta() {
    override val pageId = "size-guide"
    override val title = "মাপের নির্দেশিকা"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/products/size-guide"
    override val summary = "Supplier-listed sizes and clearly separate category measurement reference."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("size-chart","Size selection"),NativePageLink("product-detail","Product detail"))
}
@Serializable internal data class SizeMeasureInstruction(val step: Int,val instruction: String)
@Serializable internal data class CategorySizeReference(val category: String,val unit: String,
    val measurementGuide: List<SizeMeasureInstruction> = emptyList())
@Serializable internal data class CategorySizeData(val guide: CategorySizeReference? = null,val category: String? = null,val note: String? = null)
internal interface NativeSizeApi {
    @GET("api/products/size-guide") suspend fun guide(@Query("productId") productId: String): Response<ApiEnvelope<CategorySizeData>>
}
internal fun actualSizeOptions(product: ProductDetailDto): List<ProductVariantDto> = product.variants.filter {
    val name=it.variantName?.trim()?.lowercase()
    name in setOf("size","sizes","garment size","shoe size","মাপ","সাইজ","আকার") &&
        it.id.isNotBlank() && validRecordedVariantIdentity(it.variantName,it.variantValue,it.skuWire)
}.distinctBy { it.id }
internal fun sizeSelectable(product: ProductDetailDto, variant: ProductVariantDto) =
    product.isActive && product.isApproved && actualSizeOptions(product).any{it.id==variant.id} &&
        product.moq.isFinite() && product.moq>0 && minOf(product.stockQuantity,variant.stockQuantity)>=product.moq
internal fun matchedSizeReference(product: ProductDetailDto, data: CategorySizeData?) = data?.guide?.takeIf {
    data.note.isNullOrBlank() && !data.category.isNullOrBlank() && data.category == product.category?.slug && it.unit.isNotBlank()
}
internal data class NativeSizeState(val id: String="",val loading: Boolean=false,val product:ProductDetailDto?=null,
    val specs:NativeSpecs?=null,val guide:CategorySizeReference?=null,val error:Boolean=false)
internal class NativeSizeViewModel(private val context:Context):ViewModel(){
    private val _state=MutableStateFlow(NativeSizeState())
    val state=_state.asStateFlow()
    private var generation=0
    private var job:Job?=null
    fun start(id:String){
        job?.cancel();val current=++generation
        _state.value=NativeSizeState(id,loading=id.isNotBlank())
        if(id.isBlank())return
        job=viewModelScope.launch{
            try{
                val api=Retrofit.Builder().baseUrl(ServerConfig.resolve(context).trimEnd('/')+"/").client(OkHttpClient.Builder().build())
                    .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
                val pd=api.create(ProductDetailApi::class.java).product(id)
                val product=pd.body()?.takeIf{pd.isSuccessful&&it.success}?.data?.takeIf{it.id==id&&it.isActive&&it.isApproved} ?: error("unavailable")
                val specs=async{try{val r=api.create(NativeSpecApi::class.java).specifications(id);exactSpecs(product,r.body()?.takeIf{r.isSuccessful&&it.success}?.data)}catch(e:CancellationException){throw e}catch(_:Exception){null}}
                val ref=async{try{val r=api.create(NativeSizeApi::class.java).guide(id);matchedSizeReference(product,r.body()?.takeIf{r.isSuccessful&&it.success}?.data)}catch(e:CancellationException){throw e}catch(_:Exception){null}}
                val a=specs.await();val b=ref.await()
                if(current==generation)_state.value=NativeSizeState(id,product=product,specs=a,guide=b)
            }catch(e:CancellationException){throw e}catch(_:Exception){if(current==generation)_state.value=NativeSizeState(id,error=true)}
        }
    }
}
@Composable
fun SizeGuideScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=NativeSizeScreen(false,onBack,openPage,query)
@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun NativeSizeScreen(select:Boolean,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val context=LocalContext.current
    val vm:NativeSizeViewModel=viewModel(key=if(select)"native-size-chart" else "native-size-guide"){NativeSizeViewModel(context.applicationContext)}
    val s by vm.state.collectAsStateWithLifecycle()
    val id=RouteQueryHelper.queryParam(query,"productId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
    val preselected=RouteQueryHelper.queryParam(query,"variantId")
    var selected by remember(id,preselected){mutableStateOf(preselected)}
    var measuring by remember(id){mutableStateOf(false)}
    LaunchedEffect(id){vm.start(id)}
    androidx.activity.compose.BackHandler(measuring){measuring=false}
    Scaffold(topBar={TopAppBar(title={Text(if(measuring)zText("মাপ নেওয়ার নির্দেশনা","How to measure") else if(select)zText("মাপ নির্বাচন","Select size") else zText("মাপের নির্দেশিকা","Size guide"),fontSize=18.sp,fontWeight=FontWeight.Bold)},navigationIcon={
        if(onBack!=null||measuring)IconButton(onClick={if(measuring)measuring=false else onBack?.invoke()}){Icon(Icons.AutoMirrored.Outlined.ArrowBack,zText("ফিরে যান","Back"))}
    })}){padding->
        val product=s.product
        LazyColumn(Modifier.fillMaxSize().padding(padding),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            when{
                s.id!=id||s.loading->item{CircularProgressIndicator()}
                id.isBlank()->item{Text(zText("পণ্যের মাপ জানতে পণ্য বাছুন।","Choose a product to view sizes."));Button({openPage("all-products","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পণ্য দেখুন","Browse products"))}}
                s.error||product==null->item{Text(zText("পণ্যের তথ্য পাওয়া যায়নি।","Product could not be loaded."));Button({vm.start(id)},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("আবার চেষ্টা","Retry"))}}
                else->{
                    item{Text(product.name,fontWeight=FontWeight.Bold,fontSize=20.sp)}
                    val options=actualSizeOptions(product)
                    if(measuring){
                        val reference=s.guide
                        item{Text(zText("সাধারণ শ্রেণিভিত্তিক পরিমাপের নির্দেশনা। এই পণ্যের সুনির্দিষ্ট চার্ট নয়।","Category-level measuring reference only, not this product’s chart."))}
                        if(reference==null)item{Text(zText("এই পণ্যের শ্রেণির জন্য নির্দিষ্ট নির্দেশনা পাওয়া যায়নি।","No matching category guidance is available."))}
                        else{
                            item{Text(reference.category+" · "+reference.unit,fontWeight=FontWeight.SemiBold)}
                            items(reference.measurementGuide){step->Surface(shape=RoundedCornerShape(12.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()){Text(LocalZylodLanguage.current.digits(step.step.toString())+" · "+step.instruction,Modifier.padding(14.dp))}}
                        }
                        item{OutlinedButton({openPage("product-variants","productId="+Uri.encode(id))},Modifier.heightIn(min=48.dp).fillMaxWidth()){Text(zText("পণ্যের ধরন","Product variants"))}}
                    }else if(select){
                        item{Text(zText("সরবরাহকারীর প্রকাশিত মাপ নির্বাচন করুন।","Select a supplier-listed size."))}
                        if(options.isEmpty())item{Text(zText("মাপ অনুযায়ী পৃথক ভ্যারিয়েন্ট নেই।","No size-specific variant recorded."))}
                        items(options,key={it.id}){variant->
                            val enabled=sizeSelectable(product,variant)
                            Surface(shape=RoundedCornerShape(12.dp),color=if(selected==variant.id)MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()
                                .selectable(selected==variant.id,enabled=enabled,role=Role.RadioButton,onClick={selected=variant.id})){
                                Row(Modifier.padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                                    RadioButton(selected==variant.id,onClick=null,enabled=enabled)
                                    Column(Modifier.padding(start=12.dp).weight(1f)){
                                        Text(variant.variantValue.orEmpty(),fontWeight=FontWeight.Bold)
                                        Text(if(enabled)zText("ন্যূনতম অর্ডারের জন্য স্টক আছে","Stock meets minimum order") else zText("ন্যূনতম অর্ডারের পর্যাপ্ত স্টক নেই","Insufficient stock for minimum order"))
                                    }
                                }
                            }
                        }
                        val ready=options.singleOrNull{it.id==selected&&sizeSelectable(product,it)}
                        item{Button({ready?.let{openPage("product-detail","productId="+Uri.encode(id)+"&variantId="+Uri.encode(it.id))}},enabled=ready!=null,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("নির্বাচন করুন","Select and return to product"))}}
                    }else{
                        item{Text(zText("পণ্যের নথিভুক্ত মাপ","Product-listed sizes"),fontWeight=FontWeight.Bold)}
                        if(options.isEmpty())item{Text(zText("মাপ অনুযায়ী পৃথক ভ্যারিয়েন্ট নেই।","No size-specific variant recorded."))}
                        else items(options,key={it.id}){variant->Text(variant.variantValue.orEmpty(),Modifier.fillMaxWidth().padding(12.dp),fontWeight=FontWeight.Medium)}
                        item{Text(zText("নির্দিষ্ট মাপের চার্ট","Product-specific measurement chart"),fontWeight=FontWeight.Bold)}
                        item{Text(zText("ভ্যারিয়েন্টের সঙ্গে মাপের সুনির্দিষ্ট চার্ট প্রকাশ করা হয়নি। নিচে সরবরাহকারীর নথিভুক্ত তথ্য থাকলে দেখানো হচ্ছে।","No variant-linked measurement chart is published. Supplier-listed details, where available, follow."))}
                        val rows=s.specs?.specifications.orEmpty().filter{it.specName.orEmpty().lowercase().let{n->listOf("size","dimension","width","length","height","chest","waist","sleeve","মাপ","দৈর্ঘ্য","প্রস্থ","বুক").any{n.contains(it)}}}
                        if(rows.isEmpty())item{Text(zText("মাপের অতিরিক্ত তথ্য নেই।","No additional measurements recorded."))}
                        items(rows){row->Text(row.specName.orEmpty()+": "+row.specValue.orEmpty().ifBlank{zText("তথ্য নেই","Not available")},Modifier.fillMaxWidth().padding(10.dp))}
                        item{OutlinedButton({measuring=true},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("মাপ নেওয়ার নির্দেশনা","How to measure"))}}
                        item{OutlinedButton({openPage("size-chart","productId="+Uri.encode(id))},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("মাপ নির্বাচন","Select size"))}}
                    }
                    if(!select||measuring)item{Button({if(measuring)measuring=false else openPage("product-detail","productId="+Uri.encode(id))},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(measuring)zText("ফিরে যান","Back") else zText("পণ্য দেখুন","View product"))}}
                }
            }
        }
    }
}
