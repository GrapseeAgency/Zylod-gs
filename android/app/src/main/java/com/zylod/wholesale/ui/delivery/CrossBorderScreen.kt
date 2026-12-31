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
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage

@Composable internal fun CrossBorderScreen(page:BorderPage,query:String,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val fmt=statementLabels()
 val root=ShipmentRoute.parse(query)
 var chosen by rememberSaveable(page,query){mutableStateOf<String?>(root?.shipment)}
 var panel by rememberSaveable(page,query){mutableStateOf("")}
 val vm:ShipmentReadViewModel=viewModel(key="border-read:"+page+":"+query){ShipmentReadViewModel(ctx)}
 val st by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm,root){val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
  val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){chosen=root?.shipment;panel="";vm.load(root,false)}}
  cfg.registerOnSharedPreferenceChangeListener(listener);sec.registerOnSharedPreferenceChangeListener(listener);vm.load(root,false)
  onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);sec.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val own=st.order?.takeIf{vm.current(it,root)};val r=root?.copy(shipment=chosen)
 // vm.current has already established the signed-in profile owner. Never display an
 // unrecognized selected ID by silently picking a different domestic shipment.
 val fact=if(r!=null&&own!=null)marketShipmentContext(own,own.buyerId,r)else null
 val title=when(page){BorderPage.TRADE->t("আমদানি–রপ্তানি ট্র্যাক","Import/export tracking");BorderPage.CUSTOMS->t("কাস্টমসের অবস্থা","Customs status");BorderPage.FREIGHT->t("ফ্রেইট ট্র্যাকিং","Freight tracking")}
 val one=when(page){BorderPage.TRADE->t("আমদানি–রপ্তানির নথি","Import/export documents");BorderPage.CUSTOMS->t("কাস্টমস নথির অবস্থা","Customs document status");BorderPage.FREIGHT->t("কনসাইনমেন্ট বিবরণ","Consignment details")}
 val two=when(page){BorderPage.TRADE->t("চালানের তথ্য নেই","No cross-border shipment information");BorderPage.CUSTOMS->t("অতিরিক্ত তথ্যের অনুরোধ","Additional information requests");BorderPage.FREIGHT->t("ফ্রেইটের অবস্থান নেই","Freight location unavailable")}
 val foreignMissing=when(page){BorderPage.TRADE->t("আন্তর্জাতিক পরিবহনকারীর চালান বা সীমান্ত পার হওয়ার ঘটনা এই অ্যাপে যুক্ত নেই। দেশীয় চালানের রেফারেন্স দিয়ে তা নিশ্চিত করা যায় না।","No international consignment or border event feed is connected here. A domestic shipment reference cannot verify a crossing.")
 BorderPage.CUSTOMS->t("কাস্টমস কর্তৃপক্ষের অনুমোদিত ফল বা নথি এই অ্যাপে যুক্ত নেই। এটিকে অনুমোদন, প্রত্যাখ্যান বা বকেয়া শুল্ক হিসেবে ধরবেন না।","No authorized customs decision or document feed is connected. This is not clearance, rejection or a duty assessment.")
 BorderPage.FREIGHT->t("ফ্রেইট পরিবহনকারীর কনসাইনমেন্ট ও অবস্থানের উৎস যুক্ত নেই। কোনো বন্দর, যানবাহন বা পৌঁছানোর সময় অনুমান করা হয়নি।","No freight-carrier consignment or position feed is connected. No port, vehicle or arrival estimate is inferred.")}
 fun back(){if(panel.isNotEmpty())panel="" else if(chosen!=root?.shipment)chosen=root?.shipment else onBack?.invoke()}
 BackHandler(panel.isNotEmpty()||chosen!=root?.shipment){back()}
 val destination=if(fact!=null&&r!=null)ShipmentRoute(r.order,fact.shipmentId).query()else root?.query().orEmpty()
 AuthReferenceFrame(title,{back()},if(panel.isNotEmpty())t("ফিরে যান","Back")else when(page){BorderPage.TRADE->t("কাস্টমস দেখুন","View customs");BorderPage.CUSTOMS->t("সহায়তা","Help");BorderPage.FREIGHT->one},{
    when{panel.isNotEmpty()->back();page==BorderPage.TRADE->openPage("customs-clearance",destination);page==BorderPage.CUSTOMS->openPage("help-center","");else->panel="one"}
 }){
   Text(when(panel){"one"->one;"two"->two;else->title},style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("border-title"))
   AuthReferenceStatus(foreignMissing,false)
   if(panel==""){
      BLink(one,"border-first"){panel="one"};BLink(two,"border-second"){panel="two"}
   }else when(page){
     BorderPage.TRADE->Text(if(panel=="one")t("বাণিজ্যিক চালান, অনুমতিপত্র বা পরিবহন নথির অনুমোদিত কপি নেই। সাধারণ অর্ডারের চালান এর বিকল্প নয়।","No authorized commercial invoice, permit or carrier document is supplied here. An order statement is not a substitute.")else t("সরবরাহকারী বা অনুমোদিত পরিবহনকারীর কাছ থেকে নথিভুক্ত রেফারেন্স নিন। এখানে কল্পিত চালান তৈরি করা হয় না।","Ask your supplier or carrier for the documented reference. This app has not created a consignment."))
     BorderPage.CUSTOMS->{Text(if(panel=="one")t("কর্তৃপক্ষের নথি, সিদ্ধান্তের সময় বা দায়ের পরিমাণ নথিভুক্ত নেই।","No authority document, dated decision or assessed amount is available.")else t("কর্তৃপক্ষ অতিরিক্ত তথ্য চেয়েছে এমন বার্তা এখানে নেই। সাধারণ সহায়তা টিকিটে সংবেদনশীল কাস্টমস নথি দেবেন না।","No authority request for further information is on record here. Do not upload sensitive customs documents to a general support ticket."));BLink(t("সাধারণ সহায়তা","General support"),"border-help"){openPage("help-center","")}}
     BorderPage.FREIGHT->Text(if(panel=="one")t("পরিবহনকারীর নিশ্চিত কনসাইনমেন্ট নম্বর বা শেষ বাহ্যিক ঘটনা নেই।","No carrier-confirmed consignment number or external event is available.")else t("ফ্রেইটের লাইভ অবস্থান অনুপলব্ধ। দেশীয় চালকের অবস্থানকে ফ্রেইট অবস্থান বলা হয় না।","No live freight position is available. A domestic driver's position is not a freight-carrier location."))
   }
   if(panel.isEmpty()||page==BorderPage.FREIGHT&&panel=="one"){
     when{
        root==null->BLink(t("দেশীয় অর্ডার খুলুন","Open marketplace orders"),"border-orders"){openPage("buyer-orders","")}
        st.loading->LinearProgressIndicator(Modifier.fillMaxWidth())
        own==null->{Text(if(st.failure==401)t("নিজের অর্ডার দেখতে লগইন করুন।","Sign in to read your order.")else t("নিজের অর্ডার পড়া যায়নি।","Could not read your order."));BLink(if(st.failure==401)t("লগইন","Sign in")else t("আবার চেষ্টা","Retry"),"border-retry"){if(st.failure==401)openPage("login","")else vm.load(root,false)}}
        fact==null->{
          if(chosen!=null)Text(t("বাছাই করা চালান এই অর্ডারে নেই।","The selected shipment was not found in this order."))
          else Text(t("দেশীয় রেকর্ডের জন্য চালান বাছুন","Choose a marketplace shipment for context"))
          own.subOrders.forEach{leg->BLink(leg.supplier?.companyName.orEmpty().ifBlank{leg.id}+" · "+leg.id,"border-choose-"+leg.id){chosen=leg.id}}
        }
        else->Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth()){
          Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(7.dp)){
           Text(t("শুধু মার্কেটপ্লেসের রেকর্ড","Marketplace record only"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("border-market-only"))
           Text(fact.orderNumber+" · "+fact.shipmentId);fact.supplier?.let{Text(it)}
           fact.domesticReference?.let{Text(t("চালানে দেওয়া দেশীয় রেফারেন্স: ","Domestic reference on shipment: ")+it)}
           fact.lastMarketplaceEvent?.let{ev->Text(t("শেষ মার্কেটপ্লেস ঘটনা: ","Last marketplace event: ")+deliverStatus(ev.status,fmt));fmt.orderDate(ev.trackedAt)?.let{Text(it+t(" · ঢাকা"," · Dhaka"))}}
           BLink(t("মার্কেটপ্লেস চালানের সময়রেখা","Marketplace shipment timeline"),"border-domestic"){openPage("shipping-tracker",destination)}
          }}
     }
   }
 }
}
@Composable private fun BLink(text:String,tag:String,go:()->Unit){OutlinedButton(go,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag)){Text(text)}}
