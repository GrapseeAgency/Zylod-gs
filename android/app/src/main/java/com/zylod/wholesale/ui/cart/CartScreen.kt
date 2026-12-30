package com.zylod.wholesale.ui.cart

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material3.*
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.CheckoutAttemptStore
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import com.zylod.wholesale.ui.checkout.checkoutRowEligible
import com.zylod.wholesale.ui.checkout.checkoutGroupExactSubtotal
import com.zylod.wholesale.ui.pdp.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

@Composable private fun cartQty(q:Double,unit:String)=LocalZylodLanguage.current.digits(exactQuantityText(q))+" "+pdpUnit(unit)
@Composable private fun cartMoney(v:Double)=LocalZylodLanguage.current.digits(pdpExactBdt(v))
@Composable private fun cartMessage(code:String)=when(code){
    "session_ended"->zText("সেশন শেষ হয়েছে। কার্ট দেখতে লগইন করুন।","Session ended; sign in to view the cart.")
    "buyer_required"->zText("ক্রেতা অ্যাকাউন্ট প্রয়োজন।","A buyer account is required.")
    "read_failed"->zText("বর্তমান কার্ট যাচাই করা যায়নি। আবার চেষ্টা করুন।","Current cart could not be verified. Try again.")
    "outcome_unknown"->zText("কার্ট কার্যক্রমের চূড়ান্ত ফল যাচাই করা যায়নি। আবার কার্টের তথ্য দেখুন।","Unable to confirm the cart action. Refresh to reconcile.")
    "review_changed"->zText("পণ্যের বর্তমান পরিমাণ, মূল্য বা ক্রয়ের শর্ত বদলেছে। আবার যাচাই করুন।","Current cart terms changed. Review again.")
    "outcome_changed"->zText("বর্তমান কার্টে অনুরোধের ফল মেলেনি। আবার যাচাই করুন।","Requested result does not match current cart. Review again.")
    "removed_verified"->zText("পণ্যটি কার্ট থেকে বাদ হয়েছে।","Item removed from cart.")
    "quantity_verified"->zText("কার্টের বর্তমান পরিমাণ যাচাই হয়েছে।","Current cart quantity verified.")
    "quantity_receipt_verified"->zText("পরিমাণ পরিবর্তনের রসিদ যাচাই হয়েছে।","Quantity-change receipt verified.")
    "quantity_unavailable"->zText("নির্ভরযোগ্য পরিমাণ পরিবর্তনের ব্যবস্থা এখন উপলভ্য নয়।","Reviewed quantity change is not available.")
    "quantity_preview_failed"->zText("পরিমাণ পরিবর্তনের বর্তমান কোট যাচাই করা যায়নি।","Unable to review the new quantity.")
    "quantity_recover"->zText("আগের পরিমাণ পরিবর্তনের রসিদ যাচাই করুন।","Check the original quantity-change receipt.")
    "quantity_not_found"->zText("আগের রসিদ পাওয়া যায়নি। একই অনুরোধ আবার পাঠাতে পারেন।","No original receipt; you may retry the same request.")
    "quantity_journal_failed"->zText("আগের পরিমাণ পরিবর্তন যাচাই করা যায়নি।","Could not verify an earlier quantity edit.")
    "save_review_changed"->zText("পণ্য বা সংরক্ষিত পরিমাণ বদলেছে। আবার যাচাই করুন।","Cart or saved quantity changed. Review again.")
    "save_recover"->zText("আগের সংরক্ষণ কার্যক্রম যাচাই করুন। নতুন করে অনুরোধ করবেন না।","Verify the original save action before starting another.")
    "save_journal_failed"->zText("আগের সংরক্ষণ কার্যক্রম যাচাই করা যায়নি।","Could not verify the earlier save action.")
    "save_preview_failed"->zText("সংরক্ষণের তথ্য যাচাই করা যায়নি।","Could not review the saved transfer.")
    else->code
}

/** 039 native cart: seller-ID groups, truthful prices, explicit quantity /
 * remove / save review and exact selected IDs handed to existing checkout. */
@Composable
fun CartScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,openAuth:()->Unit){
    val context=LocalContext.current
    val vm:CartViewModel=viewModel{CartViewModel(context.applicationContext)}
    val store by vm.items.collectAsStateWithLifecycle()
    val authed by vm.authed.collectAsStateWithLifecycle()
    val errors by vm.itemErrors.collectAsStateWithLifecycle()
    val notice by vm.notice.collectAsStateWithLifecycle()
    val syncing by vm.syncing.collectAsStateWithLifecycle()
    val verified by vm.verified.collectAsStateWithLifecycle()
    val failure by vm.failure.collectAsStateWithLifecycle()
    val saveReview by vm.saveReview.collectAsStateWithLifecycle()
    val savePending by vm.savePending.collectAsStateWithLifecycle()
    val saveError by vm.saveError.collectAsStateWithLifecycle()
    val saveReceipt by vm.saveReceipt.collectAsStateWithLifecycle()
    val quantityReview by vm.quantityReview.collectAsStateWithLifecycle()
    val quantityPending by vm.quantityPending.collectAsStateWithLifecycle()
    val quantityNotFound by vm.quantityNotFound.collectAsStateWithLifecycle()
    val quantityError by vm.quantityError.collectAsStateWithLifecycle()
    val quantityReceipt by vm.quantityReceipt.collectAsStateWithLifecycle()
    val lang=LocalZylodLanguage.current
    val snackbar=remember{SnackbarHostState()}
    val translated=notice?.let{cartMessage(it)}
    LaunchedEffect(translated){translated?.let{snackbar.showSnackbar(it);vm.consumeNotice()}}
    LaunchedEffect(Unit){vm.refresh()}
    val same=authed&&vm.sameActiveBuyer()
    val rows=if(same&&vm.hasVisibleCart())store.items.filter(CartStore::isServerItem)else emptyList()
    val actionReady=verified&&same&&!syncing&&vm.currentForActiveBuyer()
    var deselected by rememberSaveable{mutableStateOf(arrayListOf<String>())}
    val eligible=remember(rows){rows.filter(::checkoutRowEligible)}
    val selected=remember(eligible,deselected){eligible.filter{it.id !in deselected}}
    val selectableIds=remember(eligible){eligible.mapTo(HashSet()){it.id}}
    val selectedIds=remember(selected){selected.mapTo(HashSet()){it.id}}
    LaunchedEffect(rows.map{it.id}){val ids=rows.mapTo(HashSet()){it.id};deselected=ArrayList(deselected.filter{it in ids})}
    fun choose(id:String,checked:Boolean){deselected=ArrayList(if(checked)deselected.filterNot{it==id}else(deselected+id).distinct())}
    var frozen by remember{mutableStateOf<List<CartItemData>?>(null)}
    val goBack={if(onBack!=null)onBack()else openPage("home","")}
    val title=zText("কার্ট","Your Cart")
    var recoverable by remember{mutableStateOf(false)}
    LaunchedEffect(authed,rows){
        val base=ServerConfig.cached(context)
        val user=SessionManager.userJson()?.let{runCatching{ApiClient.json.decodeFromString(CheckoutSessionUser.serializer(),it)}.getOrNull()}
        recoverable=if(authed&&!base.isNullOrBlank()&&!user?.id.isNullOrBlank())
            CheckoutAttemptStore(context.applicationContext).hasPending(checkoutAttemptScope(base,requireNotNull(user?.id))) else false
    }
    val pending=savePending
    val saved=saveReceipt
    val save=saveReview
    val quantityQuote=quantityReview
    val originalQuantity=quantityPending
    val quantityRecord=quantityReceipt
    if(same&&quantityQuote!=null&&originalQuantity==null){
        val currentRow=rows.singleOrNull{it.id==quantityQuote.cartItemId}
        val match=actionReady&&currentRow?.let{quantityQuote.matchesCartReview(it,quantityQuote.quantity)}==true
        PdpPanelFrame("design-039-01-quantity-review",zText("নতুন পরিমাণ পর্যালোচনা","Review new quantity"),
            zText("পরিমাণ নিশ্চিত করুন","Confirm quantity"),vm::clearQuantityReview,vm::confirmQuantity,
            enabled=match,headerTitle=title){
            PdpPanelCard{
                PdpPanelRow(zText("পণ্য","Product"),quantityQuote.productName,"cart-quantity-review-product")
                quantityQuote.variantSku?.let{PdpPanelRow("SKU",it,"cart-quantity-review-sku")}
                val unit=wholesaleOrderUnit(quantityQuote.unit,quantityQuote.bundleSize)
                PdpPanelRow(zText("আগের পরিমাণ","Previous quantity"),cartQty(quantityQuote.previousQuantity,unit),"cart-quantity-review-before")
                PdpPanelRow(zText("নতুন পরিমাণ","New quantity"),cartQty(quantityQuote.quantity,unit),"cart-quantity-review-target")
                PdpPanelRow(zText("আগের প্রতি এককের মূল্য","Previous unit price"),cartMoney(quantityQuote.previousUnitPrice),"cart-quantity-review-old-price")
                PdpPanelRow(zText("নতুন প্রতি এককের মূল্য","Target unit price"),cartMoney(quantityQuote.unitPrice),"cart-quantity-review-price")
                PdpPanelRow(zText("পণ্যের মূল্য","Quoted goods subtotal"),cartMoney(quantityQuote.lineGoodsAmount),"cart-quantity-review-total")
                quantityQuote.bundleSize?.takeIf{it>1}?.let{PdpPanelRow(zText("প্রতি প্যাকে","Per pack"),cartQty(it,quantityQuote.unit),"cart-quantity-review-pack")}
            }
            Text(zText("সার্ভার এই পরিমাণ ও মূল্য পুনরায় যাচাই করে তবেই পরিবর্তন করবে। পরিবহন এখানে যোগ হয়নি।","Server will recheck this exact quantity and price before updating. Shipping is excluded."),fontSize=13.sp)
            if(!match)Text(zText("বর্তমান কার্ট বদলেছে। আবার পর্যালোচনা করুন।","Current cart changed. Review again."),color=MaterialTheme.colorScheme.error)
        };return
    }
    if(same&&saved!=null){
        PdpPanelFrame("design-039-02-saved",zText("পরে কেনার জন্য সংরক্ষিত","Saved for later"),
            zText("সংরক্ষিত পণ্য দেখুন","View saved items"),vm::clearSaveReview,onAction={vm.clearSaveReview();openPage("save-for-later","")},headerTitle=title){
            PdpPanelCard{
                PdpPanelRow(zText("স্থানান্তরিত পরিমাণ","Moved quantity"),cartQty(saved.movedQuantity,wholesaleOrderUnit(saved.unit,saved.bundleSize)),"cart-saved-moved")
                PdpPanelRow(zText("রসিদে সংরক্ষিত পরিমাণ","Saved quantity on receipt"),cartQty(saved.resultingSavedQuantity,wholesaleOrderUnit(saved.unit,saved.bundleSize)),"cart-saved-quantity")
            }
            Text(zText("সার্ভারের রসিদ অনুযায়ী কার্টের লাইনটি সংরক্ষিত হয়েছে।","The server receipt confirms the cart line was moved."),fontSize=13.sp)
        };return
    }
    if(same&&save!=null&&pending==null){
        PdpPanelFrame("design-039-02-save-review",zText("পরে কেনার জন্য পর্যালোচনা","Review save for later"),
            zText("পরে কেনার জন্য সংরক্ষণ করুন","Save for later"),vm::clearSaveReview,vm::confirmSave,
            enabled=save.canConfirm()&&!syncing&&actionReady,headerTitle=title){
            PdpPanelCard{
                PdpPanelRow(zText("পণ্য","Product"),save.productName,"cart-save-product")
                PdpPanelRow(zText("কার্টে বর্তমান পরিমাণ","Current cart quantity"),cartQty(save.cartQuantity,save.purchasingUnit),"cart-save-quantity")
                PdpPanelRow(zText("আগে সংরক্ষিত","Previously saved"),cartQty(save.previousSavedQuantity,save.purchasingUnit),"cart-save-before")
                PdpPanelRow(zText("সংরক্ষণের পরিমাণ","Resulting saved quantity"),save.resultingSavedQuantity?.let{cartQty(it,save.purchasingUnit)}?:"—","cart-save-after")
            }
            save.reason?.let{Text(it,color=MaterialTheme.colorScheme.error)}
            Text(zText("এই কার্ট লাইনটি সংরক্ষিত হবে; অন্য লাইন অপরিবর্তিত থাকবে।","Only this cart line is moved; other lines are unchanged."),fontSize=13.sp)
        };return
    }
    frozen?.let{snapshot->
        val matches=actionReady&&snapshot.size==selected.size&&snapshot.zip(selected).all{(a,b)->a.sameReviewedCartRow(b)}
        PdpPanelFrame("design-039-04-selected-review",zText("নির্বাচিত পণ্যের পর্যালোচনা","Review selected items"),
            zText("চেকআউট","Proceed to Checkout"),{frozen=null},onAction={
                if(matches){frozen=null;openPage("checkout","cartItemIds="+Uri.encode(snapshot.joinToString(","){it.id}))}
            },enabled=matches&&snapshot.size in 1..50&&checkoutGroupExactSubtotal(snapshot)!=null,headerTitle=title){
            if(!matches)Text(zText("বর্তমান নির্বাচিত কার্ট বদলেছে; ফিরে আবার যাচাই করুন।","Selected cart has changed. Go back and review again."),color=MaterialTheme.colorScheme.error)
            groupedCartSupplierIds(snapshot).forEach{group->
                PdpPanelCard{
                    Text(group.value.first().supplierName.ifBlank{group.key},fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
                    group.value.forEach{item->PdpPanelRow(item.productName,cartQty(item.quantity,item.purchaseUnit)+" · "+cartMoney(item.totalPrice),"cart-reviewed-"+item.id)}
                }
            }
            PdpPanelCard{
                PdpPanelRow(zText("নির্বাচিত মোট","Selected goods subtotal"),checkoutGroupExactSubtotal(snapshot)?.toDouble()?.let{cartMoney(it)}?:"—","cart-reviewed-subtotal")
                PdpPanelRow(zText("ডেলিভারি","Shipping"),zText("চেকআউটে যাচাই হবে","Quoted at checkout"),"cart-reviewed-shipping")
            }
        };return
    }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).testTag("design-039-cart")){
        Row(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(horizontal=6.dp),verticalAlignment=Alignment.CenterVertically){
            if(onBack!=null)IconButton(onClick=goBack,modifier=Modifier.size(48.dp)){Icon(Icons.AutoMirrored.Outlined.ArrowBack,zText("ফিরে যান","Go back"))}
            Text(title,fontWeight=FontWeight.Black,fontSize=18.sp,modifier=Modifier.weight(1f).padding(start=8.dp).testTag("cart-title"))
            if(authed)TextButton(onClick={openPage("save-for-later","")},modifier=Modifier.heightIn(min=48.dp).testTag("cart-open-saved")){
                Text(zText("পরে কিনব","Saved items"))}
        }
        HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
        if(authed&&recoverable)TextButton(onClick={openPage("checkout","recover=true")},modifier=Modifier.fillMaxWidth().testTag("cart-recover-checkout")){
            Text(zText("আগের চেকআউট যাচাই করুন","Recover previous checkout"))}
        if(!authed){
            CartEmpty(true,openAuth,{openPage("home","")})
        }else{
            Box(Modifier.weight(1f)){
                LazyColumn(Modifier.fillMaxSize().testTag("cart-lines-scroll"),contentPadding=PaddingValues(12.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                    if(syncing)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                    if(failure!=null)item{
                        OutlinedCard(Modifier.fillMaxWidth().testTag("cart-read-failure")){
                            Column(Modifier.padding(12.dp)){
                                Text(cartMessage(failure!!),color=MaterialTheme.colorScheme.error)
                                OutlinedButton(onClick=vm::refresh,enabled=!syncing,modifier=Modifier.heightIn(min=48.dp)){Text(zText("আবার চেষ্টা করুন","Retry"))}
                            }
                        }
                    }
                    if(saveError!=null)item{Text(cartMessage(saveError!!),color=MaterialTheme.colorScheme.error,modifier=Modifier.testTag("cart-save-error"))}
                    if(quantityError!=null)item{Text(cartMessage(quantityError!!),color=MaterialTheme.colorScheme.error,modifier=Modifier.testTag("cart-quantity-error"))}
                    if(same&&originalQuantity!=null)item{
                        val quote=originalQuantity.quote
                        OutlinedCard(Modifier.fillMaxWidth().testTag("cart-quantity-pending")){
                            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                Text(zText("আগের পরিমাণ পরিবর্তন যাচাই করুন","Check original quantity edit"),fontWeight=FontWeight.Bold)
                                Text(quote.productName)
                                Text(cartQty(quote.quantity,wholesaleOrderUnit(quote.unit,quote.bundleSize))+" · "+cartMoney(quote.unitPrice))
                                OutlinedButton(onClick=vm::recoverQuantity,enabled=!syncing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("cart-quantity-recover")){
                                    Text(zText("রসিদ যাচাই করুন","Check receipt"))}
                                if(quantityNotFound)Button(onClick=vm::retryQuantity,enabled=!syncing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("cart-quantity-retry-original")){
                                    Text(zText("একই অনুরোধ আবার পাঠান","Retry same request"))}
                            }
                        }
                    }
                    if(same&&quantityRecord!=null)item{
                        OutlinedCard(Modifier.fillMaxWidth().testTag("cart-quantity-receipt")){
                            Column(Modifier.padding(12.dp)){
                                Text(zText("পরিমাণ পরিবর্তনের রসিদ","Quantity-change receipt"),fontWeight=FontWeight.Bold)
                                Text(quantityRecord.productName)
                                Text(cartQty(quantityRecord.quantity,wholesaleOrderUnit(quantityRecord.unit,quantityRecord.bundleSize))+" · "+cartMoney(quantityRecord.lineGoodsAmount))
                                Text(zText("এটি রেকর্ড করা পরিবর্তন; বর্তমান কার্ট নিচে দেখুন।","This records the action; current cart is shown below."),fontSize=12.sp)
                                TextButton(onClick=vm::clearQuantityReceipt){Text(zText("বন্ধ করুন","Dismiss"))}
                            }
                        }
                    }
                    if(same&&pending!=null)item{
                        OutlinedCard(Modifier.fillMaxWidth().testTag("cart-save-pending")){
                            Column(Modifier.padding(12.dp)){
                                Text(zText("আগের সংরক্ষণ কার্যক্রম","Original save action"),fontWeight=FontWeight.Bold)
                                Text(pending.productName)
                                Text(cartQty(pending.cartQuantity,pending.purchasingUnit))
                                OutlinedButton(onClick=vm::retrySave,enabled=!syncing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("cart-save-recover")){
                                    Text(zText("একই পর্যালোচিত অনুরোধ যাচাই করুন","Retry the exact reviewed action"))}
                            }
                        }
                    }
                    if(rows.isEmpty()&&actionReady)item{
                        CartEmpty(false,openAuth,{openPage("home","")})
                    }else if(rows.isNotEmpty()){
                        item{
                            Row(Modifier.fillMaxWidth().heightIn(min=48.dp),verticalAlignment=Alignment.CenterVertically){
                                Checkbox(eligible.isNotEmpty()&&selected.size==eligible.size,
                                    onCheckedChange={deselected=if(it)arrayListOf()else ArrayList(selectableIds)},
                                    enabled=actionReady&&eligible.isNotEmpty(),modifier=Modifier.testTag("cart-select-all"))
                                Text(zText("সব নির্বাচন","Select all")+" · "+lang.digits(selected.size.toString())+"/"+lang.digits(rows.size.toString()),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("cart-selected-count"))
                            }
                        }
                        groupedCartSupplierIds(rows).forEach{group->
                            item(key="supplier-"+group.key){
                                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                                    Icon(Icons.Outlined.ShoppingBag,null,tint=MaterialTheme.colorScheme.primary,modifier=Modifier.size(18.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text(group.value.first().supplierName.ifBlank{group.key},fontWeight=FontWeight.Bold,modifier=Modifier.weight(1f),fontSize=13.sp)
                                    val total=checkoutGroupExactSubtotal(group.value.filter{it.id in selectedIds})
                                    Text(total?.toDouble()?.let{cartMoney(it)}?:"—",fontSize=12.sp)
                                }
                            }
                            items(group.value,key={it.id}){item->
                                CartItemCard(item=item,selected=item.id in selectedIds,selectable=item.id in selectableIds&&actionReady,
                                    actionReady=actionReady,onSelected={choose(item.id,it)},error=errors[item.id],
                                    step=vm.stepFor(item),onSetQuantity={vm.setQuantityInput(item,it)},
                                    onRemove={vm.removeItem(item)},onSave={vm.previewSave(item)},
                                    onOpenProduct={cartProductLink(item.productId,item.variantId)?.let{openPage("product-detail",it)}})
                            }
                        }
                        item{
                            OutlinedButton(onClick={openPage("coupon-promo","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("cart-coupon")){
                                Text(zText("কুপন ব্যবহার","Coupons"));Spacer(Modifier.weight(1f))
                                Text(zText("চেকআউটে প্রযোজ্য","Apply at checkout"),fontSize=11.sp)
                            }
                        }
                    }
                }
                SnackbarHost(snackbar,Modifier.align(Alignment.BottomCenter))
            }
            if(rows.isNotEmpty()){
                val total=checkoutGroupExactSubtotal(selected)
                Surface(color=MaterialTheme.colorScheme.surfaceContainer){
                    Column(Modifier.fillMaxWidth().padding(horizontal=14.dp,vertical=9.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                            Text(zText("নির্বাচিত মোট","Selected goods subtotal"))
                            Text(total?.toDouble()?.let{cartMoney(it)}?:"—",fontWeight=FontWeight.Black,color=MaterialTheme.colorScheme.primary,
                                modifier=Modifier.testTag("cart-selected-total"))
                        }
                        Text(zText("ডেলিভারি চেকআউটে যাচাই হবে","Shipping quoted at checkout"),fontSize=11.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
                        if(selected.size>50)Text(zText("একবারে সর্বোচ্চ ৫০টি পণ্য নির্বাচন করুন।","Choose at most 50 items per checkout."),fontSize=11.sp,color=MaterialTheme.colorScheme.error)
                        Button(onClick={frozen=selected.toList()},enabled=actionReady&&selected.size in 1..50&&total!=null,
                            modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("cart-checkout")){
                            Text(zText("চেকআউট","Proceed to Checkout"),fontWeight=FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CartItemCard(item:CartItemData,selected:Boolean,selectable:Boolean,actionReady:Boolean,
    onSelected:(Boolean)->Unit,error:String?,step:Double,onSetQuantity:(String)->Unit,
    onRemove:()->Unit,onSave:()->Unit,onOpenProduct:()->Unit){
    var remove by remember{mutableStateOf(false)}
    val lang=LocalZylodLanguage.current
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                Checkbox(selected,onCheckedChange=onSelected,enabled=selectable,modifier=Modifier.testTag("cart-select-"+item.id))
                val server=ServerConfig.cached(LocalContext.current).orEmpty()
                Surface(shape=RoundedCornerShape(10.dp),modifier=Modifier.size(76.dp).testTag("cart-open-product-"+item.id).clickable(onClick=onOpenProduct)){
                    val url=productMediaUrl(item.productImage,server)
                    if(url!=null)AsyncImage(model=url,contentDescription=item.productName,contentScale=ContentScale.Fit,modifier=Modifier.fillMaxSize())
                    else Box(contentAlignment=Alignment.Center){Icon(Icons.Outlined.ShoppingBag,null,modifier=Modifier.size(26.dp))}
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)){
                    Text(item.productName,fontWeight=FontWeight.Bold,fontSize=14.sp,modifier=Modifier.clickable(onClick=onOpenProduct))
                    if(item.purchaseBasisAvailable)Text(cartQty(item.quantity,item.purchaseUnit),fontSize=12.sp)
                    if(item.variantId!=null&&item.variantIdentityAvailable){
                        Text(listOfNotNull(item.variantName,item.variantValue).joinToString(": "),fontSize=11.sp)
                        item.variantSku?.let{Text("SKU "+it,fontSize=11.sp)}
                    }
                }
            }
            if(item.pricingIssue==null){
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    Column(Modifier.weight(1f)){
                        Text(cartMoney(item.unitPrice)+" / "+pdpUnit(item.purchaseUnit),fontWeight=FontWeight.Black,color=MaterialTheme.colorScheme.primary,fontSize=15.sp)
                        Text(zText("লাইন মোট","Line total")+": "+cartMoney(item.totalPrice),fontSize=11.sp)
                    }
                    CartQuantityStepper(item,step,actionReady&&item.reviewedLineRevision?.matches(Regex("cart1:[0-9a-f]{64}"))==true,onSetQuantity)
                }
                if(item.reviewedLineRevision.isNullOrBlank())Text(zText("পর্যালোচিত পরিমাণ পরিবর্তন উপলভ্য নয়।","Reviewed quantity edit unavailable."),color=MaterialTheme.colorScheme.error,fontSize=11.sp)
                Text(zText("ন্যূনতম","MOQ")+" "+cartQty(item.moq,item.purchaseUnit),fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
                item.bundleSize?.takeIf{it>1}?.let{Text(zText("প্রতি প্যাকে","Per pack")+" "+cartQty(it,item.unit),fontSize=12.sp)}
            }else{
                Text(zText("বর্তমান পণ্য বা মূল্য কেনার জন্য উপলভ্য নয়।","Current listing or price is unavailable."),fontWeight=FontWeight.Bold,
                    color=MaterialTheme.colorScheme.error,modifier=Modifier.testTag("design-039-03-stock-price-changed-"+item.id))
                Text(item.pricingIssue,fontSize=12.sp,color=MaterialTheme.colorScheme.error)
                OutlinedButton(onClick=onOpenProduct,modifier=Modifier.heightIn(min=48.dp)){Text(zText("পণ্য আবার দেখুন","Review product"))}
            }
            error?.let{Text(cartMessage(it),fontSize=12.sp,color=MaterialTheme.colorScheme.error)}
            TextButton(onClick={remove=true},enabled=actionReady,modifier=Modifier.heightIn(min=48.dp).testTag("cart-remove-"+item.id)){
                Icon(Icons.Outlined.DeleteOutline,null);Spacer(Modifier.width(4.dp));Text(zText("সরান বা পরে কিনুন","Remove or save later"))
            }
        }
    }
    if(remove)AlertDialog(onDismissRequest={remove=false},modifier=Modifier.testTag("design-039-02-remove-review"),
        title={Text(zText("কার্ট থেকে বাদ দিন","Remove from cart"))},text={
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(item.productName,fontWeight=FontWeight.Bold)
                Text(cartQty(item.quantity,item.purchaseUnit))
                Text(zText("এই লাইনটি মুছতে বা পরে কেনার জন্য সরাতে পারেন। অন্য লাইন অপরিবর্তিত থাকবে।","Remove this line or save it for later. Other lines stay unchanged."))
                OutlinedButton(onClick={remove=false;onSave()},enabled=actionReady,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("cart-save-preview")){Text(zText("পরে কিনব","Save for later"))}
            }
        },confirmButton={TextButton(onClick={remove=false;onRemove()},enabled=actionReady,modifier=Modifier.testTag("cart-remove-confirm")){Text(zText("সরান","Remove"))}},
        dismissButton={TextButton(onClick={remove=false}){Text(zText("ফিরে যান","Cancel"))}})
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun CartQuantityStepper(item:CartItemData,step:Double,ready:Boolean,onSet:(String)->Unit){
    var open by remember{mutableStateOf(false)}
    var raw by remember(item.quantity){mutableStateOf(exactQuantityText(item.quantity))}
    val lang=LocalZylodLanguage.current
    val cap=wholesaleQuantityCap(item.stockQuantity,item.maxOrderQty)
    fun draft(delta:Int){
        raw=if(delta==0)exactQuantityText(item.quantity)else adjustedWholesaleQuantity(exactQuantityText(item.quantity),item.moq,cap,step,delta)
        open=true
    }
    Row(verticalAlignment=Alignment.CenterVertically,modifier=Modifier.border(1.dp,MaterialTheme.colorScheme.outlineVariant,RoundedCornerShape(10.dp))){
        IconButton(onClick={draft(-1)},enabled=ready&&item.quantity>item.moq,modifier=Modifier.size(48.dp)){
            Icon(Icons.Outlined.Remove,zText("কমান","Decrease quantity"),modifier=Modifier.size(17.dp))}
        Text(lang.digits(exactQuantityText(item.quantity)),fontWeight=FontWeight.Bold,fontSize=13.sp,textAlign=TextAlign.Center,
            modifier=Modifier.widthIn(min=48.dp).heightIn(min=48.dp).testTag("cart-quantity-edit-"+item.id).clickable(enabled=ready,onClick={draft(0)}).padding(10.dp))
        IconButton(onClick={draft(1)},enabled=ready&&item.quantity<cap,modifier=Modifier.size(48.dp)){
            Icon(Icons.Outlined.Add,zText("বাড়ান","Increase quantity"),modifier=Modifier.size(17.dp))}
    }
    if(open){
        val issue=wholesaleQuantityIssue(raw,item.moq,item.stockQuantity,item.maxOrderQty)
        val quantity=parseWholesaleQuantity(raw)
        AlertDialog(onDismissRequest={open=false},modifier=Modifier.semantics{testTagsAsResourceId=true}.testTag("design-039-01-quantity"),
            title={Text(zText("কার্টে পরিমাণ বদল","Edit cart quantity"))},text={
                Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
                    Text(item.productName,fontWeight=FontWeight.Bold)
                    Text(zText("আগের পরিমাণ","Previous quantity")+": "+cartQty(item.quantity,item.purchaseUnit))
                    Text(zText("ন্যূনতম","MOQ")+": "+cartQty(item.moq,item.purchaseUnit))
                    OutlinedTextField(value=lang.digits(raw),onValueChange={raw=normalizedQuantityInput(it).take(32)},
                        singleLine=true,isError=issue!=null,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),
                        modifier=Modifier.fillMaxWidth().testTag("cart-quantity-input"),label={Text(zText("নতুন পরিমাণ","New quantity")+" ("+pdpUnit(item.purchaseUnit)+")")})
                    if(issue!=null)Text(zText("সঠিক পরিমাণ, ন্যূনতম অর্ডার ও স্টক যাচাই করুন।","Check exact quantity, MOQ and stock."),color=MaterialTheme.colorScheme.error,fontSize=12.sp)
                    else if(quantity!=null)Text(zText("প্রস্তাবিত পরিমাণ","Requested quantity")+": "+cartQty(quantity,item.purchaseUnit),fontSize=12.sp)
                    Text(zText("সার্ভার বর্তমান মূল্য, স্টক ও পরিমাণ যাচাই করবে।","The server will verify current price, quantity and stock."),fontSize=12.sp)
                }
            },confirmButton={TextButton(onClick={open=false;onSet(raw)},enabled=ready&&issue==null,modifier=Modifier.testTag("cart-quantity-apply")){Text(zText("পর্যালোচনা করুন","Review"))}},
            dismissButton={TextButton(onClick={open=false}){Text(zText("ফিরে যান","Cancel"))}})
    }
}

@Composable private fun CartEmpty(guest:Boolean,onSignIn:()->Unit,onStart:()->Unit){
    Column(Modifier.fillMaxWidth().padding(28.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(10.dp)){
        Icon(Icons.Outlined.ShoppingBag,null,modifier=Modifier.size(60.dp),tint=MaterialTheme.colorScheme.onSurfaceVariant)
        Text(if(guest)zText("আপনার কার্ট দেখতে লগইন করুন","Sign in to view your cart") else zText("কার্ট খালি","Your cart is empty"),fontWeight=FontWeight.Bold)
        Text(if(guest)zText("লগইন ছাড়া কোনো সার্ভার কার্ট বা অর্ডার তৈরি হয় না।","No server cart or order is created without sign-in.")
            else zText("পাইকারি পণ্য খুঁজে কার্টে যোগ করুন।","Browse wholesale products to add to cart."),fontSize=13.sp,textAlign=TextAlign.Center)
        Button(onClick=if(guest)onSignIn else onStart,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(guest)zText("লগইন","Sign in")else zText("কেনাকাটা শুরু করুন","Start Shopping"))}
    }
}

data object CartPageMeta:com.zylod.wholesale.ui.pages.NativePageMeta(){
    override val pageId="cart"
    override val title="কার্ট"
    override val category="Cart & Checkout"
    override val kind=com.zylod.wholesale.ui.pages.NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Current owned cart, exact reviewed quantities and selected rows."
    override val tabHint="cart"
}
