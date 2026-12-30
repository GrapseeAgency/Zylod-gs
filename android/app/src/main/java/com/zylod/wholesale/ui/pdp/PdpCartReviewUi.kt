package com.zylod.wholesale.ui.pdp

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zylod.wholesale.data.api.PdpCartLine
import com.zylod.wholesale.data.api.PdpCartReviewChange
import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.wireText
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import com.zylod.wholesale.ui.wallet.formatBdt
import java.math.BigDecimal
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

/** Ordinary catalog unit prices can contain exact historical sub-poisha
 * digits. Keep all displayed reviewed digits rather than silently rounding. */
internal fun pdpExactBdt(value:Double):String {
    if(!value.isFinite())return "—"
    val exact=BigDecimal.valueOf(value).stripTrailingZeros()
    return if(exact.scale()>2 || value>Long.MAX_VALUE.toDouble()) "৳"+exact.toPlainString() else formatBdt(value)
}

@Composable
private fun reviewLineLabel(line:PdpCartLine):String {
    val lang=LocalZylodLanguage.current
    val actualUnit=line.expectedItem.wireText("unit")?:zText("একক অজানা","Unknown unit")
    val pack=(line.expectedItem["bundleSize"] as? JsonPrimitive)?.doubleOrNull
    val unit=if(pack!=null && pack>1)pdpUnit("bundle") else pdpUnit(actualUnit)
    val contents=if(pack!=null && pack>1) {
        val baseUnit=line.expectedItem.wireText("baseUnit")?:zText("একক","unit")
        " ("+lang.digits(exactQuantityText(pack))+" "+pdpUnit(baseUnit)+")"
    } else ""
    return lang.digits(pdpExactBdt(line.expectedUnitPrice))+" / "+unit+contents
}

@Composable
private fun reviewQuantity(line:PdpCartLine):String = LocalZylodLanguage.current.digits(exactQuantityText(line.quantity))+
    " "+pdpUnit(line.expectedItem.wireText("unit")?:zText("একক","unit"))

@Composable
internal fun PdpChangedTermsPanel(change:PdpCartReviewChange,onAcknowledge:()->Unit) {
    PdpPanelFrame("design-021-04-price-review",zText("মূল্য বা ক্রয়ের শর্ত বদলেছে","Price or buying terms changed"),
        zText("আবার পর্যালোচনা করুন","Review current terms"),onAcknowledge,onAcknowledge) {
        PdpPanelCard {
            PdpPanelRow(zText("আগে পর্যালোচিত","Previously reviewed"),reviewLineLabel(change.previous),"pdp-old-reviewed-price")
            HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
            PdpPanelRow(zText("বর্তমান","Current"),change.current?.let{reviewLineLabel(it)}
                ?:zText("বর্তমান ক্রয়যোগ্য শর্ত নিশ্চিত নয়","Current buying terms unavailable"),"pdp-current-reviewed-price")
            HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
            PdpPanelRow(zText("পরিমাণ","Quantity"),reviewQuantity(change.previous),"pdp-old-reviewed-quantity")
            change.previous.expectedItem.wireText("variantSku")?.let{sku->
                HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
                PdpPanelRow(zText("আগের SKU","Previous SKU"),sku,"pdp-old-reviewed-sku")
            }
            change.current?.expectedItem?.wireText("variantSku")?.let{sku->
                HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
                PdpPanelRow(zText("বর্তমান SKU","Current SKU"),sku,"pdp-current-reviewed-sku")
            }
        }
        Text(zText("এই পরিবর্তনের কারণে নতুন কার্ট যোগ হয়নি। বিস্তারিত দেখে আবার স্পষ্টভাবে কার্টে যোগ করুন।",
            "No new cart addition was made from the changed review. Check the current listing and explicitly add again."),
            color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.testTag("pdp-review-changed-explanation"))
    }
}

@Composable
internal fun PdpCartRecoveryBanner(state:PdpUiState,onRecover:()->Unit,onRetry:()->Unit,onRefresh:()->Unit) {
    val attempt=state.pendingCartAttempt
    if(attempt!=null) OutlinedCard(Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=6.dp).testTag("pdp-cart-pending")){
        Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(zText("আগের কার্ট যোগ যাচাই করুন","Check the original cart action"),fontWeight=FontWeight.Bold)
            Text(attempt.line.expectedItem.wireText("productName").orEmpty(),fontSize=14.sp)
            Text(reviewQuantity(attempt.line)+" · "+reviewLineLabel(attempt.line),fontSize=12.sp)
            if(state.cartNotFound)Text(zText("আগের কার্যক্রমের রেকর্ড পাওয়া যায়নি। একই পর্যালোচিত অনুরোধ আবার পাঠাতে পারেন।",
                "No original action was recorded. You can explicitly retry the same reviewed request."),fontSize=12.sp)
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                OutlinedButton(onClick=onRecover,enabled=!state.addingToCart,modifier=Modifier.weight(1f).heightIn(min=48.dp).testTag("pdp-recover-cart")){
                    Text(zText("রসিদ দেখুন","Check receipt"))
                }
                if(state.cartNotFound)Button(onClick=onRetry,enabled=!state.addingToCart,modifier=Modifier.weight(1f).heightIn(min=48.dp).testTag("pdp-retry-cart")){
                    Text(zText("একই অনুরোধ","Retry same action"))
                }
            }
        }
    } else if(state.cartJournalError) {
        Row(Modifier.fillMaxWidth().padding(horizontal=12.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
            Text(zText("আগের কার্ট কার্যক্রম যাচাই করা যায়নি।","Could not verify the prior cart action."),
                fontSize=12.sp,modifier=Modifier.weight(1f))
            TextButton(onClick=onRefresh,modifier=Modifier.heightIn(min=48.dp)){Text(zText("আবার চেষ্টা করুন","Retry"))}
        }
    }
}
