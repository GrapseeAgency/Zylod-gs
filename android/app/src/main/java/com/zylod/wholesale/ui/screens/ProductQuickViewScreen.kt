package com.zylod.wholesale.ui.screens

import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.home.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.nav.RouteOwnership
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import kotlinx.coroutines.CancellationException

data object ProductQuickViewPageMeta : NativePageMeta() {
    override val pageId="product-quick-view"
    override val title="পণ্যের দ্রুত প্রিভিউ"
    override val category="Shopping & Products"
    override val kind=NativePageKind.PRODUCTS
    override val endpoint:String?=null // Dedicated GET /api/products/{id}; metadata must not load a list.
    override val summary="Selected listing and current wholesale purchase terms."
    override val tabHint=""
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProductQuickViewScreen(onBack:(()->Unit)?, openPage:(String,String)->Unit, query:String) {
    val context=LocalContext.current.applicationContext
    val lang=LocalZylodLanguage.current; val t=lang::choose
    val id=remember(query){RouteOwnership.queryParam(query,"productId").ifBlank { RouteOwnership.queryParam(query,"id") }}
    val option=remember(query){RouteOwnership.queryParam(query,"variantId").takeIf(String::isNotBlank)}
    var retry by remember(id,option){mutableIntStateOf(0)}
    // A key scopes even the very first recomposition to this exact selection.
    key(id,option,retry) {
        val state by produceState<QuickPreview>(if(id.isBlank())QuickPreview.NoSelection else QuickPreview.Loading,id,option,retry) {
            if(id.isNotBlank()) {
                try {
                    val base=ServerConfig.resolve(context)
                    val result=ApiClient.productDetailApi(base).product(id)
                    value=quickPreview(id,option,base,result.code(),result.body())
                } catch(e:CancellationException){throw e}
                catch(_:Exception){value=QuickPreview.Failed}
            }
        }
        val ready=state as? QuickPreview.Ready
        val missing=state==QuickPreview.NoSelection || state==QuickPreview.Gone || state==QuickPreview.OptionGone
        val action:()->Unit={
            when {
                ready!=null -> openPage("product-detail","productId="+Uri.encode(ready.id)+(ready.option?.let { "&variantId="+Uri.encode(it.id) } ?: ""))
                state==QuickPreview.Failed -> retry++
                state==QuickPreview.OptionGone -> openPage("product-detail","productId="+Uri.encode(id))
                missing -> if(onBack!=null)onBack() else openPage("all-products","")
                else -> Unit
            }
        }
        Scaffold(modifier=Modifier.testTag("design-011-03-preview"),contentWindowInsets=WindowInsets(0,0,0,0),
            topBar={ TopAppBar(title={Text(t("পণ্যের দ্রুত প্রিভিউ","Quick product preview"),fontSize=18.sp,fontWeight=FontWeight.Bold)},
                navigationIcon={if(onBack!=null)IconButton(onClick=onBack){Icon(Icons.AutoMirrored.Outlined.ArrowBack,t("ফিরে যান","Back"))}}) },
            bottomBar={ if(state!=QuickPreview.Loading) Surface {
                Button(onClick=action,modifier=Modifier.padding(horizontal=16.dp,vertical=8.dp).fillMaxWidth().heightIn(min=48.dp).testTag("preview-action")){
                    Text(when {ready!=null->t("পণ্য দেখুন","View product");state==QuickPreview.Failed->t("আবার চেষ্টা করুন","Retry");state==QuickPreview.OptionGone->t("বর্তমান বিকল্প দেখুন","See current options");else->t("ফিরে যান","Go back")})
                }
            } }
        ){padding->
            Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                if(ready!=null){
                    val terms=homeCommercialText(ready.offer,lang)
                    val image=resolveHomeImage(ready.image,ready.catalogOrigin)
                    if(image!=null)AsyncImage(model=image,contentDescription=ready.name,contentScale=ContentScale.Fit,modifier=Modifier.fillMaxWidth().heightIn(min=100.dp,max=220.dp))
                    Text(terms.price+(terms.each?.let{" / $it"}?:""),fontSize=22.sp,fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary,modifier=Modifier.testTag("preview-price"))
                    terms.minimum?.let{Text(it,fontSize=14.sp,modifier=Modifier.testTag("preview-minimum"))}
                    OutlinedCard(Modifier.fillMaxWidth().testTag("preview-record-"+ready.id)){
                        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                            PreviewTerm(t("পণ্য","Product"),ready.name)
                            terms.contents?.let{PreviewTerm(t("একক","Pack"),it)}
                            ready.option?.let{v->PreviewTerm(t("বিকল্প","Option"),listOfNotNull(v.variantName,v.variantValue,recordedSku(v.skuWire)).joinToString(" · "))}
                            ready.supplier?.let{PreviewTerm(t("সরবরাহকারী","Supplier"),it)}
                        }
                    }
                    OutlinedButton(onClick={openPage("quick-view","productId="+Uri.encode(ready.id))},
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("preview-open-media")){
                        Text(t("ভিডিও ও মিডিয়া","Video and media"))
                    }
                    if(ready.offer.price==null) Text(t("এই প্রিভিউ থেকে ক্রয়যোগ্য দাম নিশ্চিত করা যায়নি। পণ্যের বিস্তারিত দেখুন।","This preview cannot confirm a purchasable price. Open the listing for details."))
                } else when(state){
                    QuickPreview.Loading->Box(Modifier.fillMaxWidth().heightIn(min=120.dp),contentAlignment=Alignment.Center){CircularProgressIndicator()}
                    QuickPreview.NoSelection->Text(t("কোনো পণ্য নির্বাচন করা হয়নি।","No product was selected."))
                    QuickPreview.Gone->Text(t("পণ্যটি এখন প্রকাশিত নেই বা পাওয়া যাচ্ছে না।","This listing is no longer available."))
                    QuickPreview.OptionGone->Text(t("নির্বাচিত বিকল্পটি এখন পাওয়া যাচ্ছে না। অন্য বিকল্প বেছে নিতে পণ্যের বিস্তারিত দেখুন।","The selected option is no longer available. Open the listing to review its current options."))
                    else->Text(t("এই পণ্যটি লোড হয়নি। সংযোগ যাচাই করে আবার চেষ্টা করুন।","This listing could not be loaded. Check your connection and try again."))
                }
            }
        }
    }
}
@Composable private fun PreviewTerm(label:String,value:String){
    Column(verticalArrangement=Arrangement.spacedBy(2.dp)){
        Text(label,color=MaterialTheme.colorScheme.onSurfaceVariant,fontSize=12.sp)
        Text(value,fontWeight=FontWeight.SemiBold,fontSize=15.sp)
    }
}
