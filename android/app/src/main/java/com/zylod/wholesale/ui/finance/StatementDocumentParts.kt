package com.zylod.wholesale.ui.finance

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.FileDownload
import com.zylod.wholesale.data.api.CommercialDocument
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.home.ZylodMark

/** A compact paper-style register. Large orders have an explicit continuation
 * into their complete line list rather than squeezing every row above the fold. */
@Composable internal fun StatementDocumentCard(
    d: CommercialDocument, l: StatementLabels, receipt: Boolean, onFull: () -> Unit
) {
    val rows = buildList {
        if (!receipt) add(l.t("ইনভয়েস","Statement") to d.invoiceNumber)
        add(l.t("অর্ডার","Order") to d.orderNumber)
        d.items.take(4).forEach { line ->
            add((line.originalItem?.productName ?: line.productName ?: line.name ?: l.t("অর্ডার লাইন","Order line")) to l.money(line.total))
        }
        add(l.t("অন্তর্ভুক্ত পরিবহন খরচ","Included freight") to l.money(d.freightEvidence?.includedAmount ?: d.shipping))
        val separate = d.freightEvidence?.separateShipments
        if (separate!=null && separate>0) add(l.t("আলাদা পরিবহন, মোটে নেই","Separate freight, excluded") to (l.qty(separate.toDouble())+l.t(" চালান"," shipment(s)")))
        if (d.freightEvidence==null) add(l.t("পরিবহনের শর্ত","Freight terms") to l.t("আলাদা খরচ যাচাই করা যায়নি","Separate freight not verified"))
        add(l.t("নথিভুক্ত মোট","Recorded total") to l.money(d.grandTotal))
        if (receipt) add(l.t("পেমেন্ট","Payment") to l.status(d.paymentStatus))
    }
    StatementSection {
        for ((i,row) in rows.withIndex()) {
            if(i>0) HorizontalDivider(Modifier.padding(horizontal=12.dp))
            CompactStatementFact(row.first,row.second)
        }
        if(d.items.size>4) TextButton(onClick=onFull,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
            Text(l.t("সব অর্ডার লাইন দেখুন","Show all order lines")+" ("+l.qty(d.items.size.toDouble())+")")
        }
    }
}
@Composable internal fun CompactStatementFact(label:String,value:String){
    Row(Modifier.fillMaxWidth().heightIn(min=35.dp).padding(horizontal=12.dp,vertical=6.dp),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
        Text(label,Modifier.weight(1f),style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value,Modifier.weight(1f),style=MaterialTheme.typography.bodyMedium,fontWeight=FontWeight.SemiBold,textAlign=TextAlign.End)
    }
}
@Composable internal fun StatementNotice(text:String){
    Surface(shape=RoundedCornerShape(10.dp),color=MaterialTheme.colorScheme.surfaceVariant){
        Text(text,Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=9.dp),style=MaterialTheme.typography.bodySmall)
    }
}
@Composable internal fun StatementBrand(subtitle:String){
    StatementSection {
        Column(Modifier.fillMaxWidth().padding(12.dp),horizontalAlignment=Alignment.CenterHorizontally){
            ZylodMark(Modifier.size(36.dp))
            Text("Zylod",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Black)
            Text(subtitle,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
@Composable internal fun StatementDownloadMark(label:String){
    Column(Modifier.fillMaxWidth().padding(vertical=16.dp),verticalArrangement=Arrangement.spacedBy(10.dp),horizontalAlignment=Alignment.CenterHorizontally){
        Surface(shape=RoundedCornerShape(20.dp),color=Color(0xFFE3F4EB)){
            Box(Modifier.size(64.dp),contentAlignment=Alignment.Center){
                Icon(Icons.Outlined.FileDownload,contentDescription=null,modifier=Modifier.size(36.dp),tint=Color(0xFF13734C))
            }
        }
        Text(label,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    }
}
