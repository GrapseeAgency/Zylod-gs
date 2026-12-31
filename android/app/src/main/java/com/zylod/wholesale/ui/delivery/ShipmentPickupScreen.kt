package com.zylod.wholesale.ui.delivery

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.finance.FinanceCacheKeys
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

@Composable internal fun ShipmentPickupScreen(pageId:String,query:String,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val r=ShipmentRoute.parse(query);val scoped=r?.shipment!=null
 val vm:ShipmentPickupViewModel=viewModel(key="pickup-081:"+pageId+":"+query){ShipmentPickupViewModel(ctx)}
 val s by vm.state.collectAsStateWithLifecycle()
 var search by rememberSaveable(query){mutableStateOf("")};var district by rememberSaveable(query){mutableStateOf("")}
 var detail by rememberSaveable(query){mutableStateOf<String?>(null)};var review by remember{mutableStateOf<PickupSelection?>(null)}
 fun reset(){detail=null;review=null;vm.load(r,search,district)}
 DisposableEffect(vm,r){val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
   val change=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")reset()}
   cfg.registerOnSharedPreferenceChangeListener(change);sec.registerOnSharedPreferenceChangeListener(change);reset()
   onDispose{cfg.unregisterOnSharedPreferenceChangeListener(change);sec.unregisterOnSharedPreferenceChangeListener(change)}
 }
 val canRead=r==null||vm.active(r)
 val os=s.offers?.takeIf{canRead};val dir=s.directory
 val point=os?.offers?.singleOrNull{it.point.id==detail}?.point?:s.detailPoint?.takeIf{r==null&&it.id==detail}
 val offer=os?.offers?.singleOrNull{it.point==point};val same=offer!=null&&os?.currentSelection?.let{it.offerId==offer.offerId&&it.offerRevision==offer.offerRevision}==true
 val isReview=review!=null&&os!=null&&s.pending==null&&s.receipt==null
 val nested=canRead&&(detail!=null||isReview||s.history!=null||s.receipt!=null)
 fun back(){if(isReview)review=null else if(detail!=null&&s.pending==null&&s.receipt==null){detail=null;review=null}else reset()}
 BackHandler(nested){back()}
 val confirm=isReview&&offer!=null&&r?.shipment!=null&&review==offer.terms(r.shipment,os?.currentSelection?.id)&&os?.capabilities?.canSelect==true
 val action=when{confirm->t("পয়েন্ট নিশ্চিত","Confirm point");nested->t("ফিরে যান","Back");r!=null&&!scoped->t("চালান বাছুন","Choose shipment");else->t("আমার অর্ডার","My orders")}
 AuthReferenceFrame(t("পিকআপ পয়েন্ট","Pickup points"),if(nested)({back()})else onBack,action,{
  when{confirm&&r!=null->{val v=review;review=null;detail=null;if(v!=null)vm.select(r,v)};nested->back();r!=null&&!scoped->openPage("shipping-tracker",r.query());else->openPage("my-orders","")}
 },enabled=!s.busy){
  when{
   r!=null&&!scoped->{Text(t("পিকআপের জন্য একটি নির্দিষ্ট চালান বাছুন।","Choose the specific shipment before selecting a point."))}
   s.busy&&s.directory==null&&os==null->LinearProgressIndicator(Modifier.fillMaxWidth())
   s.pending!=null&&canRead&&r!=null->{Text(t("আগের পছন্দ জমার ফল যাচাই","Check the earlier selection"),fontWeight=FontWeight.Bold)
      Text(t("ফল অনিশ্চিত। মূল রসিদ পড়লে নতুন পছন্দ তৈরি হয় না।","The outcome is uncertain. Reading the original receipt never files again."))
      if(s.message=="not_found")Text(t("এই মূল জমার রসিদ এখনও নেই।","No receipt for this original submission is recorded yet."))
      PickupButton(t("মূল রসিদ খুঁজুন","Check original receipt"),"pickup-recover"){vm.recover(r)}
      if(s.message=="not_found")PickupButton(t("একই পছন্দ আবার জমা দিন","Retry the exact original preference"),"pickup-exact-retry"){vm.retryExact(r)}
   }
   s.error!=null||!canRead->{Text(when(s.error){401->t("চালান বাছাইয়ের জন্য লগইন করুন।","Sign in to choose for a shipment.");403->t("শুধু ক্রেতা নিজের চালানের পছন্দ দিতে পারেন।","Only the buyer can select for their shipment.");404->t("এই চালান বা পিকআপ সেবা পাওয়া যায়নি।","This shipment or pickup service is unavailable.");409->t("চালান, কেন্দ্র বা পছন্দ বদলেছে। নতুন তথ্য দেখে আবার বাছুন।","The point, shipment or selection changed. Review the current terms.");else->t("বর্তমান তথ্য পড়া যায়নি।","Could not read the current information.")})
     if(s.error==401)PickupButton(t("লগইন","Sign in"),"pickup-login"){openPage("login","")}else PickupButton(t("আবার চেষ্টা","Retry"),"pickup-reload"){reset()}}
   s.receipt!=null->{val f=s.receipt!!;Text(t("পিকআপ পছন্দ নথিভুক্ত","Pickup preference recorded"),Modifier.testTag("pickup-filed"),fontWeight=FontWeight.Bold)
      PointDetails(f.point);Text(t("মূল রেফারেন্স: ","Original reference: ")+f.id);PickupDisclaimer()}
   s.history!=null->{val h=s.history!!;Text(t("বাছাইয়ের ইতিহাস","Selection history"),fontWeight=FontWeight.Bold)
      if(h.items.isEmpty())Text(t("কোনো বাছাই নথিভুক্ত নেই।","No selections are recorded."))
      h.items.forEach{f->PickupCard{Text(f.point.name,fontWeight=FontWeight.Bold);Text(f.point.publicAddress);Text(f.id);Text(l.digits(f.filedAt))}}
      if(h.nextCursor!=null)PickupButton(t("আরও ইতিহাস","Earlier selections"),"pickup-history-more"){vm.more(r,true)}}
   isReview&&point!=null->{Text(t("পিকআপ বাছাই","Review pickup selection"),Modifier.testTag("pickup-review"),fontWeight=FontWeight.Bold);PointDetails(point)
      Text(t("নির্বাচিত চালান: ","Selected shipment: ")+r?.shipment.orEmpty());PickupDisclaimer()}
   point!=null->{Text(t("পিকআপ পয়েন্টের তথ্য","Pickup point details"),Modifier.testTag("pickup-details"),fontWeight=FontWeight.Bold);PointDetails(point)
      if(offer!=null&&r?.shipment!=null&&os?.capabilities?.canSelect==true&&!same)PickupButton(t("পছন্দ পর্যালোচনা","Review this preference"),"pickup-select"){review=offer.terms(r.shipment,os.currentSelection?.id)}
      else if(same)Text(t("এই প্রস্তাবটি ইতিমধ্যেই বাছাই করা আছে।","This exact offer is already selected."))
      else Text(t("চালানের জন্য সরবরাহকারীর আলাদা প্রস্তাব ছাড়া এই কেন্দ্র বাছাই করা যায় না।","A public listing alone is not a shipment-specific offer."))}
   detail!=null&&r==null->{if(s.busy)LinearProgressIndicator(Modifier.fillMaxWidth())else if(s.message=="point_gone")Text(t("এই অনুসন্ধানে কেন্দ্রটি আর প্রকাশিত নেই।","This point is no longer in the current public results."))else dir?.items?.singleOrNull{it.id==detail}?.let{p->PickupButton(t("প্রকাশিত ঠিকানা আবার যাচাই","Check the public address again"),"pickup-detail-retry"){vm.openPublic(p)}}}
   r==null->{Text(t("সংগ্রহ কেন্দ্র বাছুন","Find a collection point"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
      if(dir?.enabled==false)Text(t("অপারেটর পিকআপ সেবা চালু করেননি। গুদামের ঠিকানা পিকআপের অনুমতি নয়।","Pickup is not enabled. A warehouse address does not authorize collection."),Modifier.testTag("pickup-disabled"))
      else{
       AuthReferenceField(t("কেন্দ্র খুঁজুন","Find a point"),search,{search=it.take(100)},t("নাম বা এলাকা","Name or area"),"pickup-query")
       AuthReferenceField(t("জেলা","District"),district,{district=it.take(80)},t("সব জেলার জন্য খালি রাখুন","Leave blank for all districts"),"pickup-district")
       PickupButton(t("খুঁজুন","Search"),"pickup-search"){reset()}
       if(dir?.items.isNullOrEmpty())Text(t("এই অনুসন্ধানে কোনো কেন্দ্র প্রকাশিত নেই।","No published points match this search."))
       dir?.items?.forEach{p->PointRow(p){detail=p.id;vm.openPublic(p)}};if(dir?.nextCursor!=null)PickupButton(t("আরও কেন্দ্র","More points"),"pickup-more"){vm.more(null)}
      }
      PickupButton(t("পণ্য পাঠানোর গুদাম দেখুন","View ship-from warehouses"),"pickup-warehouses"){openPage("warehouse-locator","")}}
   else->{Text(t("এই চালানের সংগ্রহ কেন্দ্র","Collection points for this shipment"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
      os?.currentSelection?.let{f->PickupCard{Text(t("সর্বশেষ বাছাই","Latest selection"),fontWeight=FontWeight.Bold);Text(f.point.name);Text(f.point.publicAddress)
        Text(if(os.currentSelectionEligibility=="still_offered")t("মূল প্রস্তাব এখনও চালু।","The original offer is still active.")else t("আগের বাছাই, এখনকার প্রাপ্যতার নিশ্চয়তা নয়।","Historical selection, not current availability."))}}
      if(os?.capabilities?.canSelect!=true||os.offers.isEmpty())Text(t("এই চালানের জন্য এখন বাছাইযোগ্য কেন্দ্র নেই।","There is no selectable point for this shipment right now."))
      os?.offers?.forEach{PointRow(it.point){detail=it.point.id}};if(os?.nextCursor!=null)PickupButton(t("আরও প্রস্তাব","More offers"),"pickup-more-offers"){vm.more(r)}
      PickupButton(t("বাছাইয়ের ইতিহাস","Selection history"),"pickup-history"){vm.more(r,true)};PickupDisclaimer()}
  }
  if(s.message=="read_failed")Text(t("এই পাঠটি শেষ হয়নি। আবার চেষ্টা করুন।","This read did not finish. Try again."))
 }
}
@Composable private fun PickupDisclaimer(){Text(zText("এটি সংগ্রহের পছন্দ মাত্র। সময় বা মজুত সংরক্ষিত হয়নি; পণ্য প্রস্তুত নয়। ভাড়া ও ডেলিভারি পদ্ধতি বদলায়নি।","This records a preference only. It does not book a time, reserve stock, confirm readiness, or change freight or delivery method."))}
@Composable private fun PickupButton(text:String,tag:String,block:()->Unit){OutlinedButton(block,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag)){Text(text)}}
@Composable private fun PickupCard(content:@Composable ColumnScope.()->Unit){Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp),content=content)}}
@Composable private fun PointRow(p:CollectionPoint,open:()->Unit){PickupCard{Text(p.name,fontWeight=FontWeight.Bold);Text(p.district+" · "+p.supplier.companyName);PickupButton(zText("পয়েন্টের তথ্য","Point details"),"pickup-open-"+p.id,open)}}
@Composable private fun PointDetails(p:CollectionPoint){
 val l=LocalZylodLanguage.current;val t=l::choose
 PickupCard{Text(p.name,fontWeight=FontWeight.Bold);Text(p.publicAddress);Text(listOf(p.city,p.district).distinct().joinToString(", "));Text(p.supplier.companyName)
    p.coordinates?.let{Text(t("সরবরাহকারীর দেওয়া স্থানাঙ্ক: ","Supplier-declared coordinates: ")+l.digits(it.latitude.toString()+", "+it.longitude))}
    val days=if(l.code=="en")listOf("Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday")else listOf("সোমবার","মঙ্গলবার","বুধবার","বৃহস্পতিবার","শুক্রবার","শনিবার","রবিবার")
    val h=p.openingHours;if(h==null)Text(t("খোলার সময় জানানো হয়নি।","Operating hours not supplied."))else{Text(t("ঘোষিত সময় · ঢাকা","Declared hours · Dhaka"));h.weekly.forEach{Text(days[it.day-1]+" · "+l.digits(it.opensAt+"–"+it.closesAt))}}
    val c=p.capacity;if(c!=null)Text(t("ঘোষিত দৈনিক দর্শনার্থী: ","Declared daily visits: ")+l.digits(c.declaredDailyVisits.toString())+t(" (লাইভ প্রাপ্যতা নয়)"," (not live availability)"))
 }
}
