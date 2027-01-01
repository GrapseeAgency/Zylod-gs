package com.zylod.wholesale.ui.finance

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.ui.seller.sellerRouteUri
import com.zylod.wholesale.ui.theme.ZylodLanguage

internal fun reportWindow(query:String,default:String):EarningsWindow?{
 val u=Uri.parse(sellerRouteUri(query));if(!u.queryParameterNames.all{it in setOf("period","from","to")&&u.getQueryParameters(it).size==1})return null
 val mode=u.getQueryParameter("period")?:default;val rawA=u.getQueryParameter("from");val rawB=u.getQueryParameter("to")
 if(mode!="custom"&&(rawA!=null||rawB!=null))return null
 return EarningsWindow(mode,rawA?.let(::dhakaInput),rawB?.let(::dhakaInput)).takeIf(::verifiedAnalysisWindow)
}
internal fun rangeName(p:String,l:ZylodLanguage)=when(p){"all"->l.choose("সকল তারিখ","All dates");"7d"->l.choose("গত ৭ দিন","Last 7 days");"30d"->l.choose("গত ৩০ দিন","Last 30 days");"month"->l.choose("এই মাস","This month");else->l.choose("নির্দিষ্ট তারিখ","Custom dates")}
internal fun rangeArgs(q:EarningsWindow)="period="+q.mode+(q.from?.let{"&from="+it}.orEmpty())+(q.to?.let{"&to="+it}.orEmpty())
@Composable internal fun AnalysisDates(chosen:EarningsWindow,l:ZylodLanguage,dismiss:()->Unit,apply:(EarningsWindow)->Unit){
 var mode by remember(chosen){mutableStateOf(chosen.mode)};var from by remember(chosen){mutableStateOf(chosen.from.orEmpty())};var to by remember(chosen){mutableStateOf(chosen.to.orEmpty())};val t=l::choose
 val w=if(mode=="custom")EarningsWindow(mode,dhakaInput(from),dhakaInput(to))else EarningsWindow(mode)
 AlertDialog(onDismissRequest=dismiss,title={Text(t("হিসাবের সময়সীমা","Report period"))},text={Column(verticalArrangement=Arrangement.spacedBy(4.dp)){
  Text(t("ঢাকা সময়; শুরুর ও শেষের দিন অন্তর্ভুক্ত।","Dhaka time; both dates included."))
  listOf("7d","30d","month","all","custom").chunked(2).forEach{pair->Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){pair.forEach{k->FilterChip(selected=mode==k,onClick={mode=k},label={Text(rangeName(k,l))},modifier=Modifier.heightIn(min=48.dp).testTag("report-period-"+k))}}}
  if(mode=="custom"){OutlinedTextField(from,{from=it},singleLine=true,label={Text(t("শুরু (বছর-মাস-দিন)","From (YYYY-MM-DD)"))},modifier=Modifier.fillMaxWidth().testTag("report-from"));OutlinedTextField(to,{to=it},singleLine=true,label={Text(t("শেষ (বছর-মাস-দিন)","Through (YYYY-MM-DD)"))},modifier=Modifier.fillMaxWidth().testTag("report-to"));if(from.isNotBlank()&&to.isNotBlank()&&!verifiedAnalysisWindow(w))Text(t("১ থেকে ৩৬৬ দিনের সঠিক সীমা দিন।","Enter a valid range of 1–366 days."))}
 }},confirmButton={TextButton({apply(w)},enabled=verifiedAnalysisWindow(w),modifier=Modifier.testTag("report-apply")){Text(t("প্রয়োগ করুন","Apply"))}},dismissButton={TextButton(dismiss){Text(t("বাতিল","Cancel"))}})
}
@Composable internal fun MetricTile(label:String,value:String,tag:String,modifier:Modifier=Modifier,onClick:()->Unit){
 OutlinedCard(onClick=onClick,modifier=modifier.heightIn(min=75.dp).testTag(tag),shape=RoundedCornerShape(12.dp)){Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){Text(label,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant);Text(value,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)}}
}
@Composable internal fun ReportPoints(title:String,rows:List<Pair<String,String>>,tag:String){
 OutlinedCard(Modifier.fillMaxWidth().testTag(tag),shape=RoundedCornerShape(12.dp)){Column(Modifier.padding(horizontal=12.dp,vertical=4.dp)){Text(title,fontWeight=FontWeight.Bold,modifier=Modifier.padding(vertical=10.dp));rows.forEachIndexed{i,(k,v)->if(i>0)HorizontalDivider();Row(Modifier.fillMaxWidth().heightIn(min=44.dp).padding(vertical=7.dp),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically){Text(k,Modifier.weight(1f),color=MaterialTheme.colorScheme.onSurfaceVariant);Text(v,Modifier.weight(1f),fontWeight=FontWeight.SemiBold)}}}}
}
@Composable internal fun SellerCountChart(c:List<DailyOrderCount>,l:ZylodLanguage){
 val last=c.takeLast(7);val peak=last.maxOfOrNull{it.placedOrders}?:0
 OutlinedCard(Modifier.fillMaxWidth().testTag("analysis-daily-chart"),shape=RoundedCornerShape(12.dp)){Column(Modifier.fillMaxWidth().padding(12.dp)){
 Text(l.choose("প্রতিদিনের স্বতন্ত্র অর্ডার","Distinct orders per day"),fontWeight=FontWeight.Bold);last.firstOrNull()?.let{Text(l.digits(it.day+" – "+last.last().day),style=MaterialTheme.typography.labelSmall)}
 Row(Modifier.fillMaxWidth().height(116.dp),horizontalArrangement=Arrangement.spacedBy(5.dp),verticalAlignment=Alignment.Bottom){last.forEachIndexed{i,r->Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
   Text(l.digits(r.placedOrders.toString()),style=MaterialTheme.typography.labelSmall);Box(Modifier.fillMaxWidth().height(if(peak<=0)0.dp else (59f*r.placedOrders/peak).dp).background(if(i==last.lastIndex)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.primary.copy(alpha=.24f),RoundedCornerShape(topStart=3.dp,topEnd=3.dp)));Text(l.digits(r.day.takeLast(2)),style=MaterialTheme.typography.labelSmall)
 }}};Text(l.choose("একই অর্ডারের একাধিক চালান একই দিনে একবার।","Multiple shipments of one order count once on the same day."),style=MaterialTheme.typography.labelSmall)
 }}
}
