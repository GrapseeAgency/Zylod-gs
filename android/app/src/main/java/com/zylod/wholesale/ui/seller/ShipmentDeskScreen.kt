package com.zylod.wholesale.ui.seller

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.pdp.pdpUnit
import com.zylod.wholesale.ui.theme.*
import com.zylod.wholesale.ui.wishlist.decimals

private fun demandStatus(s:String,l:ZylodLanguage)=when(s){"open"->l.choose("খোলা","Open");"quoted"->l.choose("কোট জমা আছে","Quotes submitted");"awarded"->l.choose("কোট নির্বাচিত","Awarded");"closed"->l.choose("বন্ধ","Closed");"expired"->l.choose("মেয়াদ শেষ","Expired");"pending"->l.choose("অপেক্ষমাণ","Pending");"accepted"->l.choose("গৃহীত","Accepted");"rejected"->l.choose("প্রত্যাখ্যাত","Rejected");"resolved"->l.choose("সমাধান হয়েছে","Resolved");"in_progress"->l.choose("প্রক্রিয়াধীন","In progress");else->s}
@Composable internal fun ShipmentDeskScreen(onBack:(()->Unit)?,open:(String,String)->Unit,query:String,mode:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val u=remember(query){Uri.parse(sellerRouteUri(query))}
 val oid=u.getQueryParameter("orderId");val ids=listOfNotNull(u.getQueryParameter("shipmentId"),u.getQueryParameter("subOrderId"));val sid=ids.singleOrNull();val id=u.getQueryParameter("id")
 val valid=u.queryParameterNames.all{it in(if(mode=="cases")setOf("orderId","shipmentId","subOrderId")else setOf("id"))&&u.getQueryParameters(it).size==1}&&ids.size<=1&&(sid==null)==(oid==null)
 val ref=if(oid!=null&&sid!=null)ShipmentRef(oid,sid)else null
 val vm:ShipmentDeskViewModel=viewModel(key="seller-subdesk-"+mode){ShipmentDeskViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle();val c=s.chosen;val rfq=s.request;val ticket=s.ticket;val notice=s.notice
 var q by remember(query){mutableStateOf("")}
 DisposableEffect(query,mode){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);fun enter(){vm.enter(mode,ref,id,valid)}
    val f=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")enter()};auth.registerOnSharedPreferenceChangeListener(f);cfg.registerOnSharedPreferenceChangeListener(f);enter();onDispose{auth.unregisterOnSharedPreferenceChangeListener(f);cfg.unregisterOnSharedPreferenceChangeListener(f);vm.leave()}}
 fun back(){if(!vm.backWithin())onBack?.invoke()};BackHandler(onBack!=null){back()}
 val title=if(mode=="cases")t("অর্ডারের আপত্তি ও কেস","Shipment cases")else t("বাল্ক অর্ডার চাহিদা","Wholesale demand")
 val action=when{s.issue=="login"->t("প্রবেশ করুন","Sign in");s.issue=="choose"->t("নিজের চালান বাছুন","Choose own shipment");s.shop==null->t("আবার দেখুন","Try again")
  c!=null&&c.openAs=="own_notification"&&notice==null->t("নিজের নোটিশ খুলে পঠিত করুন","Open my notice and mark read");c!=null||rfq!=null->t("তালিকায় ফিরুন","Return to list");mode=="requests"->t("চাহিদায় খুঁজুন","Search requests");else->t("কেস আবার পড়ুন","Reload cases")}
 fun primary(){when{s.issue=="login"->open("login","");s.issue=="choose"->open("seller-order-management","");s.shop==null->vm.enter(mode,ref,id,valid);c!=null&&c.openAs=="own_notification"&&notice==null->vm.openChosen();c!=null||rfq!=null->back();mode=="requests"->vm.search(q);else->vm.enter(mode,ref,id,valid)}}
 AuthReferenceFrame(title,if(onBack==null)null else ::back,action,::primary,busy=s.busy,enabled=!s.busy,modifier=Modifier.testTag("seller-desk-"+mode)){
  if(s.issue!=null)Text(when(s.issue){"login"->t("বিক্রেতা অ্যাকাউন্টে প্রবেশ করুন।","Sign in with a seller account.");"choose"->t("প্রথমে নিজের নির্দিষ্ট চালান বাছুন।","Choose one of your shipments first.");"denied"->t("অনুমোদিত সরবরাহকারীর অ্যাকাউন্ট প্রয়োজন।","Approved supplier access is required.");"scope","missing"->t("প্রাসঙ্গিক রেকর্ড পাওয়া যায়নি।","The selected record was not found.");"limit"->t("অনুরোধ সীমিত। পরে চেষ্টা করুন।","Rate limited. Try later.");else->t("তথ্য নিশ্চিত করা যায়নি।","Could not verify this record.")},Modifier.testTag("shipment-desk-problem-"+s.issue),color=MaterialTheme.colorScheme.error)
  if(s.shop!=null&&mode=="cases"){
   ref?.let{Line(t("নিজের চালান","Own shipment"),it.shipmentId)}
   if(c==null){Text(t("নিজের সহায়তা টিকিট ও ঠিকানাকৃত নোটিশ। ক্রেতার ব্যক্তিগত অভিযোগ বা প্রমাণ এখানে নেই।","Only your support tickets and addressed notices; no buyer’s private case or evidence."));s.total?.let{Text(t("রেকর্ড: ","Records: ")+l.digits(it.toString()),Modifier.testTag("shipment-case-total"))}
    for(x in s.source.drop(s.from).take(20)){OutlinedCard(onClick={vm.choose(x)},modifier=Modifier.fillMaxWidth().testTag("shipment-case-"+x.id)){Column(Modifier.padding(14.dp)){Text(x.title,fontWeight=FontWeight.Bold);Text(if(x.kind=="own_support_ticket")t("নিজের সহায়তা টিকিট","My seller support ticket")else t("আমার কাছে আসা নোটিশ","Notice addressed to me"));x.recordedStatus?.let{Text(demandStatus(it,l))};Text(l.digits(x.recordedAt))}}}
    if(s.from>0)Link(t("আগের পাতা","Previous page"),"shipment-cases-prev"){vm.casePage(false)};if(s.from+20<s.source.size||s.after!=null)Link(t("পরের পাতা","Next page"),"shipment-cases-next"){vm.casePage(true)}
   }else{Line(t("নির্বাচিত রেকর্ড","Selected record"),c.title)
    if(c.openAs=="own_notification"&&notice==null)Text(t("সম্পূর্ণ নোটিশ খুললে তা আপনার ইনবক্সে পঠিত হিসেবে নথিভুক্ত হবে।","Opening the full message marks this notice read in your inbox."),Modifier.testTag("shipment-notice-review"))
    if(notice!=null){Line(t("নিজের নোটিশ","Own notice"),notice.id,"shipment-notice-open");Text(notice.message);Line(t("নোটিশের সময়","Notice time"),l.digits(notice.timestamp))}
    if(ticket!=null){Line(t("নিজের টিকিট","Own ticket"),ticket.id,"shipment-ticket-open");Text(ticket.description);Line(t("অবস্থা","Status"),demandStatus(ticket.status,l));Line(t("নথিভুক্ত সময়","Filed at"),l.digits(ticket.createdAt))}}
  }else if(s.shop!=null){
   if(rfq==null){Text(t("বাজারে খোলা পাইকারি ক্রয়চাহিদা। এটি আপনার কাছে নিশ্চিত অর্ডার নয়।","Open marketplace demand, not an order placed with your shop."));OutlinedTextField(q,{q=it},singleLine=true,label={Text(t("চাহিদার শিরোনাম","Request title"))},modifier=Modifier.fillMaxWidth().testTag("demand-query"))
    s.total?.let{Text(t("মিলেছে: ","Matching: ")+l.digits(it.toString()),Modifier.testTag("demand-total"))}
    for(x in s.requests){OutlinedCard(onClick={vm.request(x.id)},modifier=Modifier.fillMaxWidth().testTag("demand-"+x.id)){Column(Modifier.padding(14.dp)){Text(x.title,fontWeight=FontWeight.Bold);Text(demandStatus(x.status,l));if(x.quantity!=null)Text(decimals(x.quantity,l)+" "+pdpUnit(x.unit.orEmpty()))else Text(t("চাহিদার সারি: ","Requested lines: ")+l.digits(x.itemCount.toString()))}}}
    if(s.page>1)Link(t("আগের পাতা","Previous page"),"demand-prev"){vm.requestPage(s.page-1)};if(s.page<s.pages)Link(t("পরের পাতা","Next page"),"demand-next"){vm.requestPage(s.page+1)}
   }else{Line(t("ক্রয়চাহিদা","Purchase request"),rfq.title,"demand-detail");rfq.description?.let{Text(it)};Line(t("অবস্থা","Status"),demandStatus(rfq.status,l));rfq.quantity?.let{Line(t("চাওয়া পরিমাণ","Requested quantity"),decimals(it,l)+" "+pdpUnit(rfq.unit.orEmpty()))}
    for(x in rfq.items){Line(x.productName?:t("চাহিদার সারি","Requested line"),decimals(x.quantity,l)+" "+pdpUnit(x.unit.orEmpty()));x.specifications?.let{Text(it)}}
    rfq.targetPrice?.let{Line(t("ক্রেতার লক্ষ্যদর (কোট নয়)","Buyer's target (not a quote)"),decimals(it,l))};rfq.deliveryCity?.let{Line(t("গন্তব্য শহর","Requested city"),it)};rfq.deadline?.let{Line(t("শেষ সময়","Deadline"),l.digits(it))}
    val own=rfq.myQuote;if(own==null)Text(t("এই দোকানের কোনো কোট নথিভুক্ত নেই।","No quote from this store is recorded."))else{Line(t("নিজের কোট","My quote"),own.id,"demand-own-quote");Line(t("কোটের অবস্থা","Quote status"),demandStatus(own.status,l));Line(t("পূর্ণ প্রস্তাবিত মূল্য","Quoted total"),decimals(own.totalPrice,l));own.message?.let{Text(it)}}
    rfq.convertedFulfillment?.target()?.let{x->Link(t("প্রমাণিত নিজস্ব চালান খুলুন","Open verified own shipment"),"demand-conversion"){open("seller-order-detail","orderId="+Uri.encode(x.orderId)+"&shipmentId="+Uri.encode(x.shipmentId))}}
   }
  }
 }
}
