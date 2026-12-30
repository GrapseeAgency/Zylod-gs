package com.zylod.wholesale.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.nav.RouteOwnership
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pdp.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.CancellationException

data object AddToCartConfirmationPageMeta:NativePageMeta(){
    override val pageId="add-to-cart-confirmation"
    override val title="কার্ট কার্যক্রম"
    override val category="Shopping & Products"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Actual scoped cart action receipt, distinct from current cart."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("cart","Cart"))
}

@Composable
fun AddToCartConfirmationScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val id=RouteOwnership.queryParam(query,"receiptId").ifBlank{null}
    val context=LocalContext.current
    var record by remember(id){mutableStateOf<RecordedCartAction?>(null)}
    var activeScope by remember(id){mutableStateOf<PdpCartScope?>(null)}
    val expired by SessionManager.expiredTick.collectAsState()
    var current by remember(id){mutableStateOf<CartItemData?>(null)}
    var loading by remember(id){mutableStateOf(true)}
    var attempt by remember(id){mutableIntStateOf(0)}
    var readFailed by remember(id){mutableStateOf(false)}
    val back={if(onBack!=null)onBack()else openPage("home","")}
    val lang=LocalZylodLanguage.current
    val title=zText("কার্ট কার্যক্রমের রসিদ","Cart action receipt")
    LaunchedEffect(id,attempt,expired){
        loading=true;record=null;current=null;readFailed=false;activeScope=null
        try{
            val base=ServerConfig.resolve(context)
            val active=pdpCartScope(base)
            if(active!=null){
                val saved=CartAddReceiptStore(context.applicationContext).read(active,id)
                if(!pdpCartScopeCurrent(context,active))return@LaunchedEffect
                activeScope=active;record=saved
                val itemId=saved?.result?.cartItemId?:saved?.observedCartItemId
                if(saved!=null&&itemId!=null&&saved.result.status!="rejected"){
                    val response=ApiClient.cartApi(base).getCart()
                    if(!pdpCartScopeCurrent(context,active)){record=null;return@LaunchedEffect}
                    val rows=response.body()?.takeIf{response.isSuccessful&&it.success}?.data?.suppliers
                        ?.flatMap{g->g.items.mapNotNull{it.toCartItemData(g.supplierName.orEmpty())}}
                    if(rows==null)readFailed=true
                    else current=rows.singleOrNull{it.id==itemId&&it.productId==saved.line.productId&&it.variantId==saved.line.variantId}
                }
            }
        }catch(e:CancellationException){throw e}catch(_:Exception){readFailed=true}
        finally{loading=false}
    }
    val action=record?.takeIf{activeScope?.let{scope->pdpCartScopeCurrent(context,scope)}==true}
    if(loading||action==null){
        PdpPanelFrame("design-040-unverified",title,zText("কার্ট দেখুন","View cart"),back,
            onAction={openPage("cart","")},headerTitle=title){
            if(loading)CircularProgressIndicator()else{
                Text(zText("এই অ্যাকাউন্টের যাচাইকৃত কার্ট কার্যক্রমের রসিদ পাওয়া যায়নি।","No verified cart action receipt was found for this account."))
                if(readFailed)OutlinedButton(onClick={attempt++}){Text(zText("আবার যাচাই করুন","Retry"))}
            }
        };return
    }
    val accepted=action.result.status!="rejected"
    val returnedId=action.result.cartItemId
    val observedId=action.observedCartItemId
    val statusTitle=if(!accepted)zText("কার্টে যোগ গৃহীত হয়নি","Cart addition rejected")
        else if(returnedId!=null||observedId!=null)zText("কার্টে যোগের রসিদ পাওয়া গেছে","Cart addition verified")
        else zText("কার্ট কার্যক্রমের রসিদ পাওয়া গেছে","Cart action recorded")
    PdpPanelFrame(if(accepted)"design-040-01-confirmed"else"design-040-02-rejected",statusTitle,
        if(accepted)zText("কার্ট দেখুন","View cart")else zText("পণ্যে ফিরে যান","Return to product"),back,
        onAction={
            if(accepted)openPage("cart","")else if(onBack!=null)onBack()
            else openPage("product-detail","productId="+android.net.Uri.encode(action.line.productId)+
                action.line.variantId?.let{"&variantId="+android.net.Uri.encode(it)}.orEmpty())
        },headerTitle=title){
        Text(if(accepted)"✓"else "!",color=if(accepted)androidx.compose.ui.graphics.Color(0xFF087F4B)else MaterialTheme.colorScheme.error,
            fontSize=32.sp,fontWeight=FontWeight.Black,modifier=Modifier.testTag("cart-confirmation-status"))
        PdpPanelCard{
            PdpPanelRow(zText("পণ্য","Product"),action.line.expectedItem.wireText("productName").orEmpty(),"cart-confirmation-product")
            action.line.expectedItem.wireText("variantSku")?.let{PdpPanelRow("SKU",it,"cart-confirmation-sku")}
            val unit=pdpUnit(action.line.expectedItem.wireText("unit")?:"unit")
            PdpPanelRow(zText("অনুরোধের পরিমাণ","Requested quantity"),lang.digits(exactQuantityText(action.line.quantity))+" "+unit,"cart-confirmation-quantity")
            action.receipt.id?.let{PdpPanelRow(zText("রসিদ","Receipt"),it,"cart-confirmation-id")}
            if(accepted)action.result.cartQuoteAtAdd?.lineTotal?.let{PdpPanelRow(zText("রসিদে পণ্যের মূল্য","Recorded cart-line goods"),lang.digits(pdpExactBdt(it)),"cart-confirmation-total")}
            returnedId?.let{PdpPanelRow(zText("রসিদে কার্ট লাইন","Cart item on receipt"),it,"cart-confirmation-returned-item")}
        }
        if(action.replayed)Text(zText("এটি আগের রসিদ; নতুন করে কার্টে যোগ হয়নি।","This is an earlier receipt; nothing was added again."),fontSize=12.sp)
        if(!accepted){
            Text(action.result.reason.orEmpty(),color=MaterialTheme.colorScheme.error,modifier=Modifier.testTag("cart-confirmation-reason"))
        }else{
            val row=current
            if(row!=null){
                PdpPanelCard{
                    PdpPanelRow(zText("বর্তমানে কার্টের পরিমাণ","Current cart quantity"),lang.digits(exactQuantityText(row.quantity))+" "+pdpUnit(row.purchaseUnit),"cart-confirmation-current-quantity")
                    if(row.pricingIssue==null)PdpPanelRow(zText("বর্তমানে কার্টের মূল্য","Current cart goods"),lang.digits(pdpExactBdt(row.totalPrice)),"cart-confirmation-current-total")
                    else Text(row.pricingIssue,color=MaterialTheme.colorScheme.error)
                }
            }else Text(zText("রসিদটি যাচাইকৃত, কিন্তু বর্তমান কার্ট লাইন নিশ্চিত নয়। কার্ট খুলে বর্তমান তথ্য দেখুন।","Receipt is verified, but the current cart item is unconfirmed. Open the cart for current contents."),fontSize=13.sp)
            if(readFailed)OutlinedButton(onClick={attempt++}){Text(zText("বর্তমান কার্ট আবার যাচাই করুন","Retry current cart read"))}
            OutlinedButton(onClick={openPage("home","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("কেনাকাটা চালিয়ে যান","Continue shopping"))}
        }
    }
}
