package com.zylod.wholesale.ui.screens

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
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
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.Query

data object BulkPricingPageMeta : NativePageMeta() {
    override val pageId = "bulk-pricing"
    override val title = "পরিমাণভিত্তিক মূল্য"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/products/{id}/bulk-pricing"
    override val summary = "Actual filed tiers and quantity quote for one concrete published product."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("wholesale-pricing","Review quantity price"),NativePageLink("product-detail","Product detail"))
}
@Serializable internal data class QuantityProduct(val id:String,val name:String,val currency:String?,val unit:String?,val bundleSize:Double?=null,
    val moq:Double,val stockQuantity:Double,val maxOrderQty:Double?=null)
@Serializable internal data class QuantityTier(val id:String,val minQty:Double,val maxQty:Double?=null,val pricePerUnit:Double)
@Serializable internal data class QuantityVariant(val id:String,val variantName:String?=null,val variantValue:String?=null,val sku:String?=null,val availableStock:Double,val priceOverride:Double?=null)
@Serializable internal data class QuantityStock(val quantity:Double,val basis:String)
@Serializable internal data class QuantityQuote(val quantity:Double,val productId:String,val variantId:String?=null,val currency:String?,val unit:String?,val baseUnit:String?,
    val bundleSize:Double?=null,val unitPrice:Double?=null,val lineTotal:Double?=null,val issue:String?=null,val appliedTierId:String?=null,
    val priceSource:String?=null,val reviewedItem:JsonObject?=null,val pricingBasis:String)
@Serializable internal data class QuantityPricing(val product:QuantityProduct,val priceTiers:List<QuantityTier>,val variantOptions:List<QuantityVariant>,val stockInfo:QuantityStock,val quote:QuantityQuote)
internal interface NativeQuantityPricingApi {
    @GET("api/products/{id}/bulk-pricing") suspend fun price(@Path("id") id:String,@Query("quantity") quantity:String?=null,@Query("variantId") variantId:String?=null):Response<ApiEnvelope<QuantityPricing>>
}
internal fun exactQuantityPrice(data:QuantityPricing?,id:String,variant:String?,quantity:Double?):QuantityPricing?=data?.takeIf{
    it.product.id==id && it.quote.productId==id && it.quote.variantId==variant &&
        (quantity==null || quantity==it.quote.quantity) && it.quote.quantity.isFinite() && it.quote.quantity>0 &&
        it.quote.pricingBasis=="catalog_quantity_before_cart_merges_discounts_or_shipping"
}
internal fun readyQuantityQuote(data:QuantityPricing):Boolean {
    val q=data.quote
    val item=q.reviewedItem?:return false
    fun field(key:String)=(item[key] as? JsonPrimitive)?.contentOrNull
    if(q.issue!=null||q.currency!="BDT"||q.unit.isNullOrBlank()||q.baseUnit.isNullOrBlank()||
        q.lineTotal?.let{!it.isFinite()||it<=0}!=false||q.unitPrice?.let{!it.isFinite()||it<=0}!=false||
        field("productId")!=q.productId||field("variantId")!=q.variantId) return false
    return when(q.priceSource){
        "variant_override" -> q.appliedTierId==null && data.variantOptions.any{it.id==q.variantId&&it.priceOverride==q.unitPrice}
        "tier" -> data.priceTiers.any{it.id==q.appliedTierId&&q.quantity>=it.minQty&&(it.maxQty==null||q.quantity<=it.maxQty)&&it.pricePerUnit==q.unitPrice}
        "base_price" -> q.appliedTierId==null
        else -> false
    }
}
internal data class QuantityPricingState(val id:String="",val variant:String?=null,val quantity:String="",val loading:Boolean=false,
    val data:QuantityPricing?=null,val error:Boolean=false,val reviewed:Boolean=false)
internal class QuantityPricingViewModel(private val context:Context):ViewModel(){
    private val _state=MutableStateFlow(QuantityPricingState())
    val state=_state.asStateFlow()
    private var job:Job?=null
    private var generation=0
    fun start(id:String,variant:String?,quantity:String){
        _state.value=QuantityPricingState(id,variant,quantity)
        if(id.isNotBlank())fetch(null,variant,false)
    }
    fun editQuantity(value:String){job?.cancel();++generation;_state.update{it.copy(quantity=value,loading=false,reviewed=false,error=false)}}
    fun chooseVariant(id:String?){job?.cancel();++generation;_state.update{it.copy(variant=id,loading=false,reviewed=false,error=false)}}
    fun review(){
        val s=_state.value
        val qty=parseWholesaleQuantity(s.quantity)?.takeIf{it<=10000} ?: return
        fetch(qty,s.variant,true)
    }
    fun retry(){val s=_state.value;if(s.data==null)fetch(null,s.variant,false)else review()}
    private fun fetch(quantity:Double?,variant:String?,explicit:Boolean){
        job?.cancel();val current=++generation
        val s=_state.value
        _state.update{it.copy(loading=true,error=false,reviewed=false)}
        job=viewModelScope.launch{
            try{
                val api=Retrofit.Builder().baseUrl(ServerConfig.resolve(context).trimEnd('/')+"/").client(OkHttpClient.Builder().build())
                    .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build().create(NativeQuantityPricingApi::class.java)
                val result=api.price(s.id,quantity?.let(::exactQuantityText),variant)
                val data=exactQuantityPrice(result.body()?.takeIf{result.isSuccessful&&it.success}?.data,s.id,variant,quantity)?:error("pricing unavailable")
                if(current==generation)_state.update{it.copy(data=data,loading=false,quantity=if(it.quantity.isBlank())exactQuantityText(data.product.moq)else it.quantity,reviewed=explicit)}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(current==generation)_state.update{it.copy(loading=false,error=true,reviewed=false)}}
        }
    }
}

@Composable fun BulkPricingScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=NativeQuantityPricingScreen(false,onBack,openPage,query)
@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun NativeQuantityPricingScreen(calculator:Boolean,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val context=LocalContext.current
    val vm:QuantityPricingViewModel=viewModel(key=if(calculator)"native-wholesale-price-review"else "native-bulk-price-ladder"){QuantityPricingViewModel(context.applicationContext)}
    val s by vm.state.collectAsStateWithLifecycle()
    val id=RouteQueryHelper.queryParam(query,"productId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
    val variant=RouteQueryHelper.queryParam(query,"variantId").takeIf(String::isNotBlank)
    val qty=RouteQueryHelper.queryParam(query,"quantity")
    var comparison by remember(id){mutableStateOf(false)}
    LaunchedEffect(id,variant,qty){vm.start(id,variant,qty)}
    androidx.activity.compose.BackHandler(comparison){comparison=false}
    val language=LocalZylodLanguage.current
    fun qtyText(value:Double)=language.digits(exactQuantityText(value))
    fun amount(value:Double)=language.digits("৳"+java.math.BigDecimal.valueOf(value).setScale(2,java.math.RoundingMode.HALF_UP).toPlainString())
    Scaffold(topBar={TopAppBar(title={Text(if(comparison)zText("মূল্য স্তরের তুলনা","Compare price tiers")else if(calculator)zText("পরিমাণ দিয়ে মূল্য পর্যালোচনা","Review quantity price")else zText("পরিমাণভিত্তিক মূল্য","Bulk pricing"),fontSize=18.sp,fontWeight=FontWeight.Bold)},navigationIcon={
        if(onBack!=null||comparison)IconButton(onClick={if(comparison)comparison=false else onBack?.invoke()}){Icon(Icons.AutoMirrored.Outlined.ArrowBack,zText("ফিরে যান","Back"))}
    })}){padding->
        val data=s.data
        LazyColumn(Modifier.fillMaxSize().padding(padding),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            when{
                id.isBlank()->item{Text(zText("মূল্য দেখতে পণ্য বাছুন।","Choose a product for pricing."));Button({openPage("all-products","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পণ্য দেখুন","Browse products"))}}
                s.id!=id||data==null&&s.loading->item{CircularProgressIndicator()}
                data==null->item{Text(zText("মূল্য লোড হয়নি।","Pricing could not be loaded."));Button(vm::retry,Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("আবার চেষ্টা","Retry"))}}
                else->{
                    val q=data.quote
                    item{Text(data.product.name,fontWeight=FontWeight.Bold,fontSize=20.sp)}
                    item{Text(zText("ন্যূনতম অর্ডার: ","Minimum order: ")+qtyText(data.product.moq)+" "+(q.unit ?: zText("একক অজানা","Unit unknown")))
                        q.bundleSize?.takeIf{it>1}?.let{Text(zText("প্রতি প্যাকে ","Per bundle: ")+qtyText(it)+" "+q.baseUnit.orEmpty())}}
                    if(!calculator||comparison){
                        item{Text(zText("তালিকাভুক্ত পরিমাণ স্তর; নির্বাচিত ভ্যারিয়েন্টের নিজস্ব মূল্য প্রযোজ্য হতে পারে।","Listed quantity tiers; a selected variant may have its own price."))}
                        if(data.priceTiers.isEmpty())item{Text(zText("মূল্য স্তর নথিভুক্ত নেই।","No price tiers recorded."))}
                        items(data.priceTiers,key={it.id}){tier->
                            Surface(shape=RoundedCornerShape(14.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()){
                                Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                                    Text(qtyText(tier.minQty)+(tier.maxQty?.let{" – "+qtyText(it)}?:"+")+" "+q.unit.orEmpty(),fontWeight=FontWeight.SemiBold)
                                    Text(if(data.product.currency=="BDT"&&tier.pricePerUnit.isFinite()&&tier.pricePerUnit>0)amount(tier.pricePerUnit)+zText(" / একক"," / unit")else zText("মূল্য অনুপলব্ধ","Price unavailable"),fontSize=20.sp,fontWeight=FontWeight.Bold)
                                    Text(if(s.variant==q.variantId&&q.appliedTierId==tier.id&&s.reviewed&&readyQuantityQuote(data))zText("বর্তমান পরিমাণে প্রযোজ্য","Applied to reviewed quantity")else zText("নির্দিষ্ট পরিমাণ যাচাই করুন","Review a specific quantity"))
                                }
                            }
                        }
                        item{OutlinedButton({if(comparison)comparison=false else comparison=true},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(comparison)zText("ফিরে যান","Back")else zText("মূল্য স্তরের তুলনা","Compare tiers"))}}
                        item{Button({openPage("wholesale-pricing","productId="+Uri.encode(id)+(s.variant?.let{"&variantId="+Uri.encode(it)}?:""))},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পরিমাণ দিয়ে মূল্য পর্যালোচনা","Review quantity price"))}}
                    }else{
                        if(data.variantOptions.isNotEmpty()){
                            item{Text(zText("ভ্যারিয়েন্ট বাছুন","Select variant"),fontWeight=FontWeight.Bold)}
                            items(data.variantOptions,key={it.id}){v->
                                val enabled=v.id.isNotBlank()&&v.availableStock>=data.product.moq
                                Surface(shape=RoundedCornerShape(12.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth().selectable(s.variant==v.id,enabled=enabled,role=Role.RadioButton,onClick={vm.chooseVariant(v.id)})){
                                    Row(Modifier.padding(12.dp),verticalAlignment=Alignment.CenterVertically){RadioButton(s.variant==v.id,onClick=null,enabled=enabled);Column(Modifier.weight(1f).padding(start=12.dp)){Text(listOfNotNull(v.variantName,v.variantValue).joinToString(" · "));Text(if(enabled)zText("ন্যূনতম অর্ডারের স্টক আছে","Stock meets minimum")else zText("স্টক কম","Insufficient stock"))}}
                                }
                            }
                        }
                        item{OutlinedTextField(s.quantity,vm::editQuantity,label={Text(zText("পরিমাণ","Quantity"))},singleLine=true,
                            keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),modifier=Modifier.fillMaxWidth(),
                            isError=s.quantity.isNotEmpty()&&parseWholesaleQuantity(s.quantity)?.let{it<=10000}!=true,
                            supportingText={Text(zText("ধনাত্মক পরিমাণ, সর্বোচ্চ দুই দশমিক।","Positive quantity, up to two decimal places."))})}
                        item{Button(vm::review,enabled=!s.loading&&parseWholesaleQuantity(s.quantity)?.let{it<=10000}==true&&(data.variantOptions.isEmpty()||s.variant!=null),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(s.loading)zText("যাচাই হচ্ছে…","Checking…")else zText("সার্ভার মূল্য যাচাই করুন","Review server price"))}}
                        if(s.error)item{Text(zText("মূল্য আবার যাচাই করতে হবে।","Price needs to be reviewed again."))}
                        if(s.reviewed)item{
                            Surface(shape=RoundedCornerShape(14.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()){
                                Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                    if(readyQuantityQuote(data)){
                                        Text(zText("প্রতি একক","Unit price")+" · "+amount(q.unitPrice!!),fontWeight=FontWeight.SemiBold)
                                        Text(zText("পণ্যের মোট","Merchandise total")+" · "+amount(q.lineTotal!!),fontSize=20.sp,fontWeight=FontWeight.Bold)
                                        Text(when(q.priceSource){"variant_override"->zText("ভ্যারিয়েন্টের নিজস্ব মূল্য","Variant-specific price");"tier"->zText("প্রযোজ্য পরিমাণ স্তর","Applicable quantity tier");else->zText("তালিকাভুক্ত মূল মূল্য","Base listing price")})
                                        Text(zText("কার্টে মেশানো, ছাড় ও পরিবহন খরচের আগে। স্টক সংরক্ষিত নয়।","Before cart merges, discounts and freight. Stock is not reserved."))
                                        OutlinedButton({openPage("bulk-order-form","productId="+Uri.encode(id)+(q.variantId?.let{"&variantId="+Uri.encode(it)}?:"")+"&quantity="+Uri.encode(exactQuantityText(q.quantity)))},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("বাল্ক অর্ডারে পরিমাণ পুনরায় যাচাই","Review quantity in bulk order"))}
                                    }else Text(when(q.issue){
                                        "variant_required"->zText("ভ্যারিয়েন্ট বাছুন","Choose variant")
                                        "below_current_moq"->zText("ন্যূনতম অর্ডারের চেয়ে কম","Below current minimum")
                                        "above_current_maximum"->zText("সর্বোচ্চ অর্ডারের চেয়ে বেশি","Above current maximum")
                                        "insufficient_stock"->zText("পর্যাপ্ত স্টক নেই","Insufficient stock")
                                        else->zText("এই পরিমাণের নিশ্চিত মূল্য পাওয়া যায়নি।","No confirmed quote for this quantity.")
                                    })
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
