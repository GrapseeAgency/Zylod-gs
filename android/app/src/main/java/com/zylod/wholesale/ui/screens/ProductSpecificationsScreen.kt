package com.zylod.wholesale.ui.screens

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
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
import retrofit2.http.Path

data object ProductSpecificationsPageMeta : NativePageMeta() {
    override val pageId = "product-specifications"
    override val title = "পণ্যের বিবরণ"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/products/{id}/specifications"
    override val summary = "Product-scoped specifications and recorded certificates."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("product-detail", "Product detail"), NativePageLink("product-qa", "Product Q&A"))
}

@Serializable internal data class NativeSpecOwner(val id: String, val name: String? = null)
@Serializable internal data class NativeSpecRow(val id: String, val specName: String? = null, val specValue: String? = null)
@Serializable internal data class NativeSpecs(val product: NativeSpecOwner, val specifications: List<NativeSpecRow>, val groupedSpecifications: Map<String,List<SpecItemDto>>)
@Serializable internal data class NativeCertificate(val id: String, val certName: String, val certNumber: String? = null,
    val issuedBy: String? = null, val issuedAt: String? = null, val expiresAt: String? = null, val status: String? = null)
@Serializable internal data class NativeCertificates(val data: List<NativeCertificate>, val count: Int)
internal interface NativeSpecApi {
    @GET("api/products/{id}/specifications") suspend fun specifications(@Path("id") id: String): Response<ApiEnvelope<NativeSpecs>>
    @GET("api/products/{id}/certifications") suspend fun certifications(@Path("id") id: String): Response<NativeCertificates>
}
internal fun exactSpecs(product: ProductDetailDto, data: NativeSpecs?): NativeSpecs? = data?.takeIf {
    product.isActive && product.isApproved && product.id == it.product.id
}
internal data class NativeSpecState(val id: String = "", val loading: Boolean = false, val product: ProductDetailDto? = null,
    val specs: NativeSpecs? = null, val certs: List<NativeCertificate>? = null, val error: Boolean = false)
internal class NativeSpecViewModel(private val context: Context) : ViewModel() {
    private val _state = MutableStateFlow(NativeSpecState())
    val state = _state.asStateFlow()
    private var job: Job? = null
    private var generation = 0
    fun start(id: String) {
        job?.cancel(); val request = ++generation
        _state.value = NativeSpecState(id=id, loading=id.isNotBlank())
        if (id.isBlank()) return
        job = viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(context).trimEnd('/') + "/"
                val api = Retrofit.Builder().baseUrl(base).client(OkHttpClient.Builder().build())
                    .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
                val pd = api.create(ProductDetailApi::class.java).product(id)
                val product = pd.body()?.takeIf { pd.isSuccessful && it.success }?.data?.takeIf {
                    it.id == id && it.isActive && it.isApproved
                } ?: error("product unavailable")
                val specApi = api.create(NativeSpecApi::class.java)
                val specs = async { try {
                    val result = specApi.specifications(id)
                    exactSpecs(product, result.body()?.takeIf { result.isSuccessful && it.success }?.data)
                } catch (e: CancellationException) { throw e } catch (_: Exception) { null } }
                val certs = async { try {
                    val result = specApi.certifications(id)
                    result.body()?.takeIf { result.isSuccessful && it.count == it.data.size }?.data
                        ?.filter { it.id.isNotBlank() && it.certName.isNotBlank() }?.distinctBy { it.id }
                } catch (e: CancellationException) { throw e } catch (_: Exception) { null } }
                val data = specs.await(); val records = certs.await()
                if (request == generation) _state.value = NativeSpecState(id, product=product, specs=data, certs=records)
            } catch (e: CancellationException) { throw e } catch (_: Exception) {
                if (request == generation) _state.value = NativeSpecState(id, error=true)
            }
        }
    }
}

private enum class SpecView { SUMMARY, COMPLETE, CERTIFICATES }
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProductSpecificationsScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    val context = LocalContext.current
    val vm: NativeSpecViewModel = viewModel(key="native-specifications") { NativeSpecViewModel(context.applicationContext) }
    val s by vm.state.collectAsStateWithLifecycle()
    val id = RouteQueryHelper.queryParam(query,"productId").ifBlank { RouteQueryHelper.queryParam(query,"id") }
    var selection by remember(id) { mutableStateOf(SpecView.SUMMARY) }
    LaunchedEffect(id) { vm.start(id) }
    androidx.activity.compose.BackHandler(selection != SpecView.SUMMARY) { selection = SpecView.SUMMARY }
    Scaffold(topBar={ TopAppBar(title={ Text(when(selection){
        SpecView.SUMMARY -> zText("পণ্যের বিবরণ", "Product specifications")
        SpecView.COMPLETE -> zText("সম্পূর্ণ বৈশিষ্ট্য", "All specifications")
        SpecView.CERTIFICATES -> zText("সনদ ও সামঞ্জস্য", "Certificates and compliance")
    }, fontSize=18.sp,fontWeight=FontWeight.Bold) }, navigationIcon={
        if(onBack != null || selection != SpecView.SUMMARY) IconButton(onClick={
            if(selection != SpecView.SUMMARY) selection = SpecView.SUMMARY else onBack?.invoke()
        }) { Icon(Icons.AutoMirrored.Outlined.ArrowBack,zText("ফিরে যান","Back")) }
    }) }) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding),contentPadding=PaddingValues(16.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)) {
            when {
                s.id != id || s.loading -> item { CircularProgressIndicator() }
                id.isBlank() -> item {
                    Text(zText("বিবরণ জানতে একটি পণ্য বাছুন।", "Choose a product to view its specifications."))
                    Button({openPage("all-products","")}, Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text(zText("পণ্য দেখুন","Browse products")) }
                }
                s.error || s.product == null -> item {
                    Text(zText("পণ্যটি পাওয়া যায়নি বা সংযোগে সমস্যা হয়েছে।","Product is unavailable or the connection failed."))
                    Button({vm.start(id)}, Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text(zText("আবার চেষ্টা","Retry")) }
                }
                else -> {
                    item { Text(s.product?.name.orEmpty(),fontSize=20.sp,fontWeight=FontWeight.Bold) }
                    if(selection != SpecView.CERTIFICATES) {
                        item { Text(zText("সরবরাহকারীর প্রকাশিত তথ্য", "Supplier-listed information"), fontWeight=FontWeight.SemiBold) }
                        val rows = s.specs?.specifications
                        if(rows == null) item { Text(zText("বৈশিষ্ট্য লোড হয়নি।","Specifications could not be loaded.")); TextButton({vm.start(id)}) { Text(zText("আবার চেষ্টা","Retry")) } }
                        else if(rows.isEmpty()) item { Text(zText("বৈশিষ্ট্যের তথ্য নেই।","No specifications recorded.")) }
                        else items(if(selection == SpecView.SUMMARY) rows.take(6) else rows){ row ->
                            SpecValue(row.specName?.takeIf(String::isNotBlank) ?: zText("নাম নেই","Name unavailable"),
                                row.specValue?.takeIf(String::isNotBlank) ?: zText("তথ্য নেই","Not available"))
                        }
                        if(selection == SpecView.SUMMARY) {
                            item { OutlinedButton({selection=SpecView.COMPLETE}, Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text(zText("সম্পূর্ণ বৈশিষ্ট্য","All specifications")) } }
                            item { OutlinedButton({selection=SpecView.CERTIFICATES}, Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text(zText("সনদ ও সামঞ্জস্য","Certificates and compliance")) } }
                        }
                    } else {
                        item { Text(zText("সরবরাহকারীর নথিভুক্ত দাবি। স্বাধীন যাচাই নিশ্চিত নয়।","Supplier-recorded claims; independent verification is not confirmed.")) }
                        val records=s.certs
                        if(records == null) item { Text(zText("সনদের তথ্য লোড হয়নি।","Certificates could not be loaded.")); TextButton({vm.start(id)}) { Text(zText("আবার চেষ্টা","Retry")) } }
                        else if(records.isEmpty()) item { Text(zText("কোনো সনদ নথিভুক্ত নেই।","No certificate recorded.")) }
                        else items(records,key={it.id}) { cert ->
                            Surface(shape=RoundedCornerShape(14.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                                    Text(cert.certName,fontWeight=FontWeight.Bold)
                                    SpecValue(zText("প্রদানকারী","Issuer"),cert.issuedBy.orEmpty().ifBlank { zText("তথ্য নেই","Not available") })
                                    SpecValue(zText("সনদের নম্বর","Certificate number"),cert.certNumber.orEmpty().ifBlank { zText("তথ্য নেই","Not available") })
                                    SpecValue(zText("প্রদানের তারিখ","Issued"),cert.issuedAt?.let { LocalZylodLanguage.current.digits(it.take(10)) } ?: zText("তথ্য নেই","Not available"))
                                    SpecValue(zText("মেয়াদ","Expiry"),cert.expiresAt?.let { LocalZylodLanguage.current.digits(it.take(10)) } ?: zText("মেয়াদ লেখা নেই","No expiry recorded"))
                                    Text(when(cert.status) {
                                        "expired" -> zText("মেয়াদ শেষ","Expired")
                                        "expiring_soon" -> zText("শিগগির মেয়াদ শেষ","Expiry approaching")
                                        "active" -> zText("নথিতে মেয়াদ শেষ দেখানো হয়নি","Not marked expired")
                                        "not_yet_issued" -> zText("নথির প্রদানের তারিখ ভবিষ্যতে","Recorded issue date is in the future")
                                        "no_expiry_recorded" -> zText("মেয়াদের তারিখ নথিভুক্ত নেই","No expiry recorded")
                                        "inconsistent_dates" -> zText("নথির তারিখে অসঙ্গতি","Inconsistent recorded dates")
                                        else -> zText("মেয়াদের অবস্থা অজানা","Expiry status unknown")
                                    })
                                }
                            }
                        }
                        item { OutlinedButton({openPage("product-qa","productId="+Uri.encode(id))}, Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text(zText("পণ্য প্রশ্নোত্তর","Product Q&A")) } }
                    }
                    item { Button({ if(selection == SpecView.SUMMARY) openPage("product-detail","productId="+Uri.encode(id)) else selection=SpecView.SUMMARY }, Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text(if(selection==SpecView.SUMMARY) zText("পণ্যে ফিরুন","Back to product") else zText("ফিরে যান","Back")) } }
                }
            }
        }
    }
}
@Composable private fun SpecValue(label: String,value: String) {
    Surface(shape=RoundedCornerShape(10.dp), color=MaterialTheme.colorScheme.surfaceContainerLow, modifier=Modifier.fillMaxWidth()) {
        Row(Modifier.padding(14.dp), horizontalArrangement=Arrangement.spacedBy(12.dp), verticalAlignment=Alignment.Top) {
            Text(label,Modifier.weight(1f),color=MaterialTheme.colorScheme.onSurfaceVariant)
            Text(value,Modifier.weight(1.2f),fontWeight=FontWeight.Medium)
        }
    }
}
