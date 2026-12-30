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
import androidx.compose.ui.unit.sp

@OptIn(ExperimentalComposeUiApi::class)
@Composable
internal fun SavedMoveReviewPanel(st:SavedMoveState,vm:SavedMoveReviewViewModel,openCart:()->Unit){
    if(!st.visible)return
    var forget by remember(st.pending?.reviewKey){mutableStateOf(false)}
    val review=st.pending ?: st.review
    val receipt=st.receipt
    AlertDialog(modifier=Modifier.semantics{testTagsAsResourceId=true},onDismissRequest=vm::dismiss,
        title={Text(if(receipt!=null)"Cart move receipt" else if(st.pending!=null)"Previously reviewed move" else "Review saved item",fontWeight=FontWeight.Bold)},
        text={
            Column(Modifier.testTag("saved-move-scroll").verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(7.dp)){
                if(receipt!=null){
                    Text(if(st.replayed)"Original move receipt (not added again)." else "Saved item moved to the cart.",fontWeight=FontWeight.Bold)
                    Text("Added: "+moveDecimal(receipt.addedQuantity)+" · cart now: "+moveDecimal(receipt.cartQuantity))
                    Text("Cart line goods: ৳"+moveDecimal(receipt.cartLineGoods)+" before delivery. No order was placed.")
                    Text("Cart item: "+receipt.cartItemId,modifier=Modifier.testTag("saved-move-receipt"))
                }else{
                    if(st.pending!=null)Text("A previous confirmation may already have reached the server. Retry only the exact same reviewed move, or inspect the cart.")
                    if(st.row!=null && st.pending==null){
                        Text(st.row.savedPurchase().saved)
                        OutlinedTextField(st.typed,onValueChange=vm::edit,label={Text("Replacement quantity (optional)")},singleLine=true,
                            enabled=!st.sending,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),
                            modifier=Modifier.fillMaxWidth().testTag("saved-move-quantity"))
                        Text("Leave blank to review the saved quantity. No amount is raised to the minimum automatically.",fontSize=11.sp)
                        OutlinedButton(onClick=vm::review,enabled=!st.sending && !st.loading,modifier=Modifier.testTag("saved-move-preview")){Text("Review current terms")}
                    }
                    if(st.loading)Text("Checking current cart and listing…")
                    review?.let{r->
                        Text(r.productName ?: "Saved product",fontWeight=FontWeight.Bold)
                        r.productSku?.let{Text("Listing SKU: "+it)}
                        if(r.variantId!=null)Text(listOfNotNull(r.variantName,r.variantValue,r.variantSku?.let{"SKU "+it}).joinToString(" · ").ifBlank{"Saved option: "+r.variantId})
                        Text("Requested: "+(moveDecimal(r.requestedQuantity) ?: "unknown")+" "+r.purchasingUnit.orEmpty(),modifier=Modifier.testTag("saved-reviewed-quantity"))
                        r.moq?.let{Text("Current minimum: "+moveDecimal(it))};r.availableStock?.let{Text("Available: "+moveDecimal(it))}
                        if(r.authorizable()){
                            Text("Already in cart: "+moveDecimal(r.previousCartQuantity)+" · resulting quantity: "+moveDecimal(r.cartQuantity))
                            Text("Current price per purchase unit: ৳"+moveDecimal(r.currentUnitPrice))
                            Text("Resulting full cart line: ৳"+moveDecimal(r.cartLineGoods)+" before delivery.",modifier=Modifier.testTag("saved-reviewed-total"))
                        }else Text(r.reason?.takeIf(String::isNotBlank) ?: "This saved option and quantity cannot be moved on the current terms.")
                    }
                    st.error?.let{Text(it,color=MaterialTheme.colorScheme.error)}
                    if(st.pending!=null && !st.sending){
                        OutlinedButton(onClick=openCart){Text("Check my cart")}
                        if(forget){Text("This clears only the local retry record. It cannot undo any cart movement.")
                            TextButton(onClick=vm::forgetAfterCartCheck){Text("I checked the cart; forget this retry")}}
                        else TextButton(onClick={forget=true}){Text("Stop retrying this move")}
                    }
                }
            }
        },confirmButton={
            if(receipt!=null) TextButton(onClick=openCart){Text("View cart")}
            else TextButton(onClick=vm::confirm,enabled=review?.authorizable()==true && !st.sending && !st.loading,modifier=Modifier.testTag("saved-confirm-move")){
                Text(if(st.sending)"Checking receipt…" else if(st.pending!=null)"Retry same move" else "Move reviewed quantity")
            }
        },dismissButton={TextButton(onClick=vm::dismiss,enabled=!st.sending){Text("Close")}})
}
