package com.zylod.wholesale.ui.wishlist

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.ui.theme.*

private fun reasonText(reason:String?,l:ZylodLanguage):String {
 val b=when{
    reason==null->"এই বিকল্পটির বর্তমান শর্ত নিশ্চিত করা যায়নি।"
    reason.startsWith("This listing")->"পণ্যটি এখন আর প্রকাশিত নেই।"
    reason.startsWith("The current purchasing unit")->"বর্তমান ক্রয় একক বা মুদ্রা সমর্থিত নয়।"
    reason.startsWith("The saved option")->"সংরক্ষিত বিকল্পটি আর নেই। অন্য বিকল্প বেছে নেওয়া হয়নি।"
    reason.startsWith("This saved item has no")->"এই পণ্যে কোনো বিকল্প সংরক্ষিত নেই। পণ্যের পাতায় একটি বেছে নিন।"
    reason.contains("below the current minimum")->"চাওয়া পরিমাণ বর্তমান সর্বনিম্ন পরিমাণের কম। আপনি চাইলে নিজে পরিমাণ বদলাতে পারেন।"
    reason.contains("exceeds the allowed maximum")->"কার্টের মোট পরিমাণ সর্বোচ্চ সীমার বেশি।"
    reason.contains("exceeds current stock")->"এই বিকল্পের বর্তমান মজুদের চেয়ে কার্টের মোট পরিমাণ বেশি।"
    reason.startsWith("The supplier")->"কার্টে থাকা পণ্যটির সরবরাহকারী বদলেছে। আগে কার্ট দেখুন।"
    else->"বর্তমান পরিমাণ, মূল্য বা ক্রয় এককের শর্ত নিশ্চিত করা যায়নি।"
 }
 return l.choose(b,reason?:"The saved option and quantity cannot be moved on the current terms.")
}
@OptIn(ExperimentalComposeUiApi::class)
@Composable internal fun SavedMoveReviewPanel(st:SavedMoveState,vm:SavedMoveReviewViewModel,openCart:()->Unit){
 if(!st.visible)return
 val l=LocalZylodLanguage.current;val t=l::choose;fun n(x:Double?)=moveDecimal(x)?.let(l::digits)?:t("অজানা","unknown")
 val r=st.pending?:st.review;val x=st.receipt;var forget by remember(st.pending?.reviewKey){mutableStateOf(false)}
 val heading=when{x!=null->t("কার্টে নেওয়ার রসিদ","Cart move receipt");st.pending!=null->t("আগের সিদ্ধান্ত যাচাই","Previously reviewed move");else->t("কার্টে নেওয়ার আগে দেখুন","Review saved item")}
 AlertDialog(modifier=Modifier.semantics{testTagsAsResourceId=true},onDismissRequest=vm::dismiss,title={Text(heading,fontWeight=FontWeight.Bold)},text={
    Column(Modifier.testTag("saved-move-scroll").verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
        if(x!=null){
            Text(if(st.replayed)t("আগের মূল রসিদ। আবার যোগ হয়নি।","Original move receipt (not added again).") else t("সংরক্ষিত পণ্যটি কার্টে নেওয়া হয়েছে।","Saved item moved to the cart."),fontWeight=FontWeight.Bold)
            Text(t("যোগ হয়েছে: ","Added: ")+n(x.addedQuantity)+t(" · তখন কার্টে মোট: "," · resulting cart quantity: ")+n(x.cartQuantity))
            Text(t("তখন পণ্যগুলোর মূল্য: ৳","Goods at the time: ৳")+n(x.cartLineGoods)+t("। পরিবহন খরচ আলাদা। অর্ডার করা হয়নি।",". Delivery is separate. No order was placed."))
            Text(t("কার্টের পণ্য: ","Cart item: ")+x.cartItemId,Modifier.testTag("saved-move-receipt"))
        }else{
            if(st.row!=null && st.pending==null){
                Text(t("সংরক্ষিত পরিমাণ: ","Saved quantity: ")+n(st.row.quantity))
                OutlinedTextField(st.typed,vm::edit,label={Text(t("নতুন পরিমাণ (ঐচ্ছিক)","Replacement quantity (optional)"))},singleLine=true,enabled=!st.sending,
                    keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),modifier=Modifier.fillMaxWidth().testTag("saved-move-quantity"))
                Text(t("খালি রাখলে সংরক্ষিত পরিমাণ যাচাই হবে। পরিমাণ নিজে থেকে বাড়ানো হবে না।","Leave blank to review the saved quantity. The amount is never raised automatically."),style=MaterialTheme.typography.bodySmall)
                OutlinedButton(onClick=vm::review,enabled=!st.sending&&!st.loading,modifier=Modifier.testTag("saved-move-preview")){Text(t("বর্তমান শর্ত দেখুন","Review current terms"))}
            }
            if(st.loading)LinearProgressIndicator(Modifier.fillMaxWidth())
            r?.let{
                Text(it.productName?:t("সংরক্ষিত পণ্য","Saved product"),fontWeight=FontWeight.Bold)
                it.productSku?.let{sku->Text(t("পণ্যের SKU: ","Listing SKU: ")+sku)}
                if(it.variantId!=null)Text(listOfNotNull(it.variantName,it.variantValue,it.variantSku?.let{sku->"SKU "+sku}).joinToString(" · ").ifBlank{t("বিকল্প: ","Saved option: ")+it.variantId})
                val u=shelfPurchaseLabel(it.unit,it.purchasingUnit,it.bundleSize,l)
                Text(t("চাওয়া পরিমাণ: ","Requested: ")+n(it.requestedQuantity)+" "+u,Modifier.testTag("saved-reviewed-quantity"))
                it.moq?.let{q->Text(t("সর্বনিম্ন: ","Current minimum: ")+n(q))};it.availableStock?.let{q->Text(t("মজুদ: ","Available: ")+n(q))}
                if(it.authorizable()){
                    Text(t("কার্টে আগে: ","Already in cart: ")+n(it.previousCartQuantity)+t(" · পরে মোট: "," · resulting quantity: ")+n(it.cartQuantity))
                    Text(t("প্রতি ক্রয় এককের মূল্য: ৳","Current price per purchase unit: ৳")+n(it.currentUnitPrice))
                    Text(t("পরিবহন ছাড়া পণ্যগুলোর মোট: ৳","Resulting full cart line before delivery: ৳")+n(it.cartLineGoods),Modifier.testTag("saved-reviewed-total"))
                }else Text(reasonText(it.reason,l))
            }
            st.error?.let{Text(when(it){
                "absent"->t("এই সিদ্ধান্তের মূল রসিদ এখনও নেই। একই শর্তে আবার পাঠাতে চাইলে নিশ্চিত করুন।","No original receipt was found. Confirm only if you want to send this same reviewed move.")
                "conflict"->t("পণ্যটির রসিদ ভিন্ন সিদ্ধান্তের। এটি সফল হয়েছে ধরে নেবেন না।","The recorded transfer belongs to a different review. Do not treat this move as successful.")
                "quantity"->t("ধনাত্মক পরিমাণ দিন, দশমিকের পরে সর্বোচ্চ দুই ঘর।","Enter a positive quantity with up to two decimal places.")
                "terms"->t("এই বিকল্প ও পরিমাণের শর্ত যাচাই হয়নি। কিছু সরানো হয়নি।","Could not verify this selection. No move was requested.")
                "storage"->t("আগের সিদ্ধান্তটি নিরাপদে পড়া যায়নি। আগে কার্ট দেখুন।","The saved decision could not be read safely. Check your cart.")
                else->t("কার্ট বদলেছে কি না নিশ্চিত নয়। আগের মূল রসিদ যাচাই করুন।","The transfer is unconfirmed. Check the original receipt instead of adding again.")
            },color=MaterialTheme.colorScheme.error)}
            if(st.pending!=null && !st.loading&&!st.sending){
                OutlinedButton(onClick=vm::original,modifier=Modifier.testTag("saved-read-original")){Text(t("মূল রসিদ যাচাই","Check original receipt"))}
                TextButton(onClick=openCart){Text(t("কার্ট দেখুন","Check my cart"))}
                if(st.absent||st.conflict){
                    if(forget){Text(t("শুধু এই ডিভাইসের সিদ্ধান্ত মুছবে; কার্ট বদলাবে না।","This clears only the local decision; it cannot change the cart."))
                        TextButton(onClick=vm::forgetAfterCartCheck){Text(t("কার্ট দেখেছি, সিদ্ধান্ত সরান","I checked the cart; forget this decision"))}}
                    else TextButton(onClick={forget=true}){Text(t("আবার পাঠাব না","Stop retrying this move"))}
                }
            }
        }
    }
 },confirmButton={
    if(x!=null)TextButton(onClick=openCart){Text(t("কার্ট দেখুন","View cart"))}
    else TextButton(onClick=vm::confirm,enabled=r?.authorizable()==true&&!st.sending&&!st.loading&&(st.pending==null||st.absent),modifier=Modifier.testTag("saved-confirm-move")){
        Text(if(st.sending)t("যাচাই চলছে","Checking receipt…")else if(st.pending!=null)t("একই সিদ্ধান্ত পাঠান","Send the same reviewed move") else t("যাচাই করা পরিমাণ কার্টে নিন","Move reviewed quantity"))}
 },dismissButton={TextButton(onClick=vm::dismiss,enabled=!st.sending,modifier=Modifier.testTag("saved-close-move")){Text(t("বন্ধ করুন","Close"))}})
}
