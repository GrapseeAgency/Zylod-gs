package com.zylod.wholesale.ui.delivery
import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.finance.*
import kotlinx.serialization.json.*

@Composable internal fun ArrangementScreen(r:ShipmentRoute,slots:Boolean,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val t=l::t
 val vm:ShipmentArrangementViewModel=viewModel(key="native-shipment-arrangements:"+slots+":"+r.query()){ShipmentArrangementViewModel(ctx)}
 val st by vm.state.collectAsStateWithLifecycle()
 var panel by remember(r,slots){mutableStateOf("")};var start by remember{mutableStateOf("")};var end by remember{mutableStateOf("")};var selectedReason by remember{mutableStateOf("")}
 var review by remember{mutableStateOf<JsonObject?>(null)};var selectedOffer by remember{mutableStateOf<SlotRecord?>(null)};var invalid by remember{mutableStateOf(false)}
 fun reset(){panel="";start="";end="";selectedReason="";review=null;selectedOffer=null;invalid=false}
 DisposableEffect(vm,r,slots){
   val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
   val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){reset();vm.load(r,slots)}}
   cfg.registerOnSharedPreferenceChangeListener(listener);sec.registerOnSharedPreferenceChangeListener(listener);vm.load(r,slots)
   onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);sec.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val current=vm.active(r);val a=st.attempts?.takeIf{current};val b=st.slots?.takeIf{current};val hist=st.history?.takeIf{current}
 val receipt=st.receipt?.takeIf{current};val window=st.window?.takeIf{current};val pending=st.pending?.takeIf{current}
 val back:()->Unit={if(review!=null){review=null;invalid=false}else if(panel.isNotBlank()){reset()}else if(hist!=null||receipt!=null||window!=null){reset();vm.browse(r)}else onBack?.invoke()}
 BackHandler(review!=null||panel.isNotBlank()||hist!=null||receipt!=null||window!=null){back()}
 if(panel=="preference"&&b?.viewerRole=="buyer"){DatePreferenceScreen(r.order,{panel=""},openPage);return}
 val title=if(slots)t("ডেলিভারির সময় পরিবর্তন","Change delivery time")else t("মিস হওয়া ডেলিভারি","Missed delivery")
 Scaffold(containerColor=Color(0xfffbfaf9),topBar={StatementHeader(title,l,back)}){pad->key(panel,review!=null,receipt?.id,window?.id,hist!=null){
  LazyColumn(Modifier.fillMaxSize().padding(pad).padding(horizontal=14.dp),verticalArrangement=Arrangement.spacedBy(10.dp),contentPadding=PaddingValues(vertical=12.dp)){
   item{StatementSection{StatementFact(t("অর্ডার","Order"),r.order);StatementFact(t("নির্বাচিত চালান","Selected shipment"),r.shipment!!)}}
   when{
   pending!=null->item{StatementNotice(if(st.info=="not_found")t("মূল জমা এখনও নথিভুক্ত নেই। নতুন অনুরোধ পাঠাবেন না।","The original filing is not recorded yet. Do not send another request.")else t("আগের জমার ফল অনিশ্চিত। শুধু মূল রসিদ পড়ুন।","The previous filing is unconfirmed. Check only its original receipt."))
       DAction(t("মূল রসিদ খুঁজুন","Read original filing"),"arrangement-recover",!st.busy){vm.recover(r)}}
   st.busy->item{LinearProgressIndicator(Modifier.fillMaxWidth())}
   st.error!=null&&st.info=="slot_gone"->item{DTitle(t("সময়টি আর উপলব্ধ নেই","The selected window is no longer available"),"window-unavailable")
      StatementNotice(t("নতুন সময় নিশ্চিত হয়নি। বর্তমান প্রস্তাব থেকে অন্য সময় বেছে নিন।","No new appointment was booked. Choose again from current offers."))
      DAction(t("আবার সময় বাছুন","Choose another window"),"window-choose-again"){reset();vm.load(r,slots)}}
   st.error!=null->item{if(st.info=="changed")StatementNotice(t("দায়িত্ব, তারিখ বা সময়ের সংস্করণ গ্রহণ হয়নি। বর্তমান অবস্থা আবার দেখুন।","The assignment, time or offer revision was not accepted. Reload the current record."))
      StatementProblem(st.error!!,l,{reset();vm.load(r,slots)}){openPage("login","")}}
   !current->item{StatementNotice(t("চালানের অনুমতি নিশ্চিত নয়।","Shipment access not confirmed."))}
   receipt!=null->item{DTitle(t("চালকের প্রতিবেদন নথিভুক্ত","Driver report filed"),"attempt-filed");AttemptCard(receipt)
       DAction(t("বর্তমান প্রতিবেদন দেখুন","Read current reports"),"attempt-return"){reset();vm.browse(r)}}
   window!=null->item{DTitle(if(window.kind=="booking")t("চালকের সঙ্গে সময় নথিভুক্ত","Appointment recorded with driver")else t("সময়ের প্রস্তাব নথিভুক্ত","Time offer recorded"),"window-filed");SlotCard(window)
       DAction(t("বর্তমান সময়সূচি দেখুন","Read current schedule"),"window-return"){reset();vm.browse(r)}}
   hist!=null->{item{DTitle(t("সময় গ্রহণের ইতিহাস","Accepted appointment history"),"window-history-list");if(hist.items.isEmpty())StatementNotice(t("কোনো গ্রহণের নথি নেই।","No booking has been recorded."))}
       items(hist.items,key={it.id}){SlotCard(it)};if(hist.nextCursor!=null)item{DAction(t("আরও ইতিহাস","Earlier bookings"),"window-history-more"){vm.browse(r,true,true)}}}
   review!=null->item{val v=review!!
       DTitle(t("জমার আগে পর্যালোচনা","Review before filing"),"arrangement-review")
       StatementSection{StatementFact(t("দায়িত্ব","Driver assignment"),v["expectedAssignmentId"]!!.jsonPrimitive.content)
         when(v["action"]?.jsonPrimitive?.content){
           "book"->{selectedOffer?.let{SlotCard(it)};b?.currentBooking?.let{StatementFact(t("আগের সময়ের রেফারেন্স","Replaces appointment"),it.id)}}
           "offer"->{StatementFact(t("শুরু (ঢাকা)","Starts (Dhaka)"),l.orderDate(v["startsAt"]!!.jsonPrimitive.content)?:start);StatementFact(t("শেষ (ঢাকা)","Ends (Dhaka)"),l.orderDate(v["endsAt"]!!.jsonPrimitive.content)?:end)}
           else->{StatementFact(t("কারণ","Reason"),attemptLabel(v["reason"]!!.jsonPrimitive.content,l));StatementFact(t("চেষ্টা (ঢাকা)","Attempt (Dhaka)"),l.orderDate(v["attemptedAt"]!!.jsonPrimitive.content)?:start)}
         }}
       StatementNotice(if(slots)t("এটি নির্বাচিত চালানের সময়। বাইরের ক্যারিয়ার নিশ্চিত নয়; ডেলিভারি, নগদ সংগ্রহ বা অতিরিক্ত ফি নিশ্চিত নয়।","Selected shipment only. External carrier confirmation, delivery guarantee, collection and fees are not recorded.")
          else t("এটি চালকের নিজের প্রতিবেদন। ক্রেতার সম্মতি, প্রত্যাখ্যান বা জরিমানা নয়।","This is the driver's report, not buyer acknowledgement, refusal or a fee."))
       DAction(t("পর্যালোচিত তথ্য জমা দিন","File reviewed terms"),"arrangement-submit"){review=null;panel="";vm.file(r,v)}
       DAction(t("সংশোধন করুন","Edit"),"arrangement-edit"){review=null}}
   a!=null->when(panel){
      "report"->item{DTitle(t("চেষ্টার কারণ","Attempt reason"),"attempt-draft")
        a.reasonCodes.forEach{reason->DChoice(attemptLabel(reason,l),selectedReason==reason,"attempt-why-"+reason){selectedReason=reason;invalid=false}}
        TimeField(t("চেষ্টার সময় (ঢাকা)","Attempt time (Dhaka)"),"attempt-time",start){start=it;invalid=false}
        if(invalid)StatementNotice(t("বাস্তব কারণ ও অতীতের সঠিক তারিখ-সময় দিন।","Enter the actual reason and a valid past date and time."))
        DAction(t("জমার আগে দেখুন","Review report"),"attempt-review"){val v=a.command(r,selectedReason,start,System.currentTimeMillis());if(v==null)invalid=true else review=Json.encodeToJsonElement(ReportAttempt.serializer(),v).jsonObject}}
      "attempts"->{item{DTitle(t("মিসের কারণ ও চেষ্টা","Reported attempts and reasons"),"attempt-history")
        if(a.attempts.isEmpty())StatementNotice(t("মিসের কারণ বা চালকের প্রতিবেদন নথিভুক্ত নেই।","No reason or driver attempt has been recorded."))}
        items(a.attempts,key={it.id}){AttemptCard(it)};if(a.nextCursor!=null)item{DAction(t("আগের প্রতিবেদন","Earlier reports"),"attempt-more"){vm.browse(r,more=true)}}}
      "retry"->item{StatementNotice(t("সম্পূর্ণ অর্ডারের পছন্দের তারিখ আর এই চালানের প্রস্তাবিত সময় এক নয়। চালকের আসল প্রস্তাব ছাড়া নতুন সময় নিশ্চিত নয়।","An order-wide date preference is not this shipment's appointment. A new time requires a real assigned-driver offer."))
         DAction(t("চালানের প্রস্তাবিত সময় দেখুন","View actual shipment windows"),"attempt-open-windows"){openPage("reschedule-delivery",r.query())}}
      else->item{DTitle(t("চালানের ডেলিভারি চেষ্টা","Shipment delivery attempts"),"attempt-main");a.attempts.firstOrNull()?.let{AttemptCard(it)}
         if(a.attempts.isEmpty())StatementNotice(t("কোনো মিস হওয়ার নথি নেই। চালানের অবস্থা থেকে চেষ্টা অনুমান করা হয় না।","No missed attempt is recorded. Shipment status alone is not an attempt."))
         DAction(t("মিসের কারণ","Attempt reasons"),"shipment-attempt"){panel="attempts"}
         if(a.capabilities.canFile)DAction(t("নিজের ডেলিভারি চেষ্টা নথিভুক্ত করুন","Record your delivery attempt"),"attempt-new"){panel="report"}
         DAction(t("পুনরায় ডেলিভারির বিকল্প","Redelivery options"),"shipment-redelivery"){panel="retry"}}
   }
   b!=null->when(panel){
      "offer"->item{DTitle(t("চালকের প্রস্তাবিত সময়","Driver time offer"),"window-new-offer");TimeField(t("শুরু (ঢাকা)","Start (Dhaka)"),"window-from",start){start=it;invalid=false}
        TimeField(t("শেষ (ঢাকা)","End (Dhaka)"),"window-to",end){end=it;invalid=false}
        if(invalid)StatementNotice(t("ভবিষ্যতের বৈধ শুরু ও তার পরের শেষ সময় দিন।","Enter a valid future start and a later end."))
        DAction(t("প্রস্তাব পর্যালোচনা","Review offer"),"window-offer-review"){val v=b.offer(r,start,end,System.currentTimeMillis());if(v==null)invalid=true else review=v}}
      else->{
        item{DTitle(t("চালানের উপলব্ধ সময়","Available shipment windows"),"window-main")
          b.currentBooking?.let{SlotCard(it);StatementFact(t("বর্তমান সময়ের অবস্থা","Current appointment"),when(b.currentBookingStatus){"window_elapsed"->t("সময় পার হয়েছে","Window elapsed");"window_in_progress"->t("সময় চলছে","Window in progress");else->t("আসন্ন","Upcoming")})}
          if(b.offers.isEmpty())StatementNotice(when(b.capabilities.reason){"operator_not_configured"->t("এই সেবায় চালকের সময় বুকিং চালু নেই।","Assigned-driver appointments are not enabled.")
             "no_current_assignment"->t("বর্তমান একক চালকের দায়িত্ব নিশ্চিত নয়।","No unique current assignment is confirmed.")
             "shipment_not_in_transit"->t("এই চালান এখন সময় গ্রহণের উপযুক্ত নয়।","The shipment is not in a bookable state.")
             else->t("এই চালকের কোনো আসল সময়ের প্রস্তাব নেই।","The assigned driver has not offered any available times.")})}
        items(b.offers,key={it.id}){o->SlotCard(o);if(b.capabilities.canBook)DAction(if(o.available==true)t("এই সময় পর্যালোচনা","Review this window")else t("আর উপলব্ধ নেই","Unavailable"),"window-select-"+o.id,o.available==true){
             val v=b.book(r,o,System.currentTimeMillis());if(v==null){vm.browse(r)}else{selectedOffer=o;review=v}}}
        if(b.nextCursor!=null)item{DAction(t("আরও সময়","More windows"),"window-more"){vm.browse(r,more=true)}}
        item{if(b.capabilities.canOffer)DAction(t("সময়ের প্রস্তাব দিন","Offer a window"),"window-new"){panel="offer"}
           DAction(t("গ্রহণের ইতিহাস","Booking history"),"window-history"){vm.browse(r,true)}
           DAction(t("বর্তমান তালিকা আবার পড়ুন","Refresh availability"),"window-refresh"){vm.browse(r)}
           if(b.viewerRole=="buyer")DAction(t("পুরো অর্ডারের পছন্দের তারিখ জানান","Request an order-wide preferred date"),"window-preference"){panel="preference"}
           if(b.viewerRole=="buyer")DAction(t("ডেলিভারি চেষ্টা দেখুন","Read shipment attempts"),"window-attempts"){openPage("missed-delivery",r.query())}}
      }
   }
   }
  }
 }}}
@Composable private fun DTitle(label:String,tag:String){Text(label,Modifier.testTag(tag),fontSize=19.sp,fontWeight=FontWeight.Bold)}
@Composable private fun DAction(label:String,tag:String,enabled:Boolean=true,go:()->Unit){OutlinedButton(go,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag),enabled=enabled){Text(label)}}
@Composable private fun DChoice(label:String,selected:Boolean,tag:String,go:()->Unit){OutlinedButton(go,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag)){RadioButton(selected,null);Text(label,Modifier.weight(1f).padding(start=8.dp))}}
@Composable private fun TimeField(label:String,tag:String,value:String,change:(String)->Unit){OutlinedTextField(value,{if(it.length<=16)change(it)},Modifier.fillMaxWidth().testTag(tag),singleLine=true,label={Text(label)},placeholder={Text("YYYY-MM-DD HH:mm")})}
private fun attemptLabel(reason:String,l:StatementLabels)=when(reason){
 "receiving_site_closed"->l.t("পণ্য গ্রহণের স্থান বন্ধ","Receiving site closed");"recipient_unavailable"->l.t("প্রাপক উপস্থিত ছিলেন না","Recipient unavailable")
 "site_access_unavailable"->l.t("স্থানে প্রবেশ করা যায়নি","Site access unavailable");"address_not_located"->l.t("ঠিকানা খুঁজে পাওয়া যায়নি","Address not located")
 else->l.t("অন্যান্য (বিস্তারিত নথিভুক্ত নেই)","Other, not specified")}
@Composable private fun AttemptCard(p:MissedAttempt){val l=statementLabels();val t=l::t;StatementSection{StatementFact(t("চালকের দেওয়া কারণ","Driver-reported reason"),attemptLabel(p.reason,l))
 StatementFact(t("চেষ্টার সময় (ঢাকা)","Stated attempt (Dhaka)"),l.orderDate(p.attemptedAt)?:p.attemptedAt)
 StatementFact(t("প্রতিবেদন জমা (ঢাকা)","Filed (Dhaka)"),l.orderDate(p.filedAt)?:p.filedAt);StatementFact(t("মূল রেফারেন্স","Original reference"),p.id)}
 StatementNotice(t("চালকের প্রতিবেদন; ক্রেতার স্বীকৃতি বা ক্যারিয়ারের যাচাই নয়। ফি বা নতুন সময় নির্ধারিত হয়নি।","Driver report only. No buyer acknowledgement, independent carrier verification, fee or rescheduling."))}
@Composable private fun SlotCard(v:SlotRecord){val l=statementLabels();val t=l::t
 StatementSection{StatementFact(if(v.kind=="booking")t("গ্রহণের রেফারেন্স","Booking reference")else t("প্রস্তাবের রেফারেন্স","Offer reference"),v.id)
 StatementFact(t("শুরু (ঢাকা)","Starts (Dhaka)"),l.orderDate(v.startsAt)?:v.startsAt);StatementFact(t("শেষ (ঢাকা)","Ends (Dhaka)"),l.orderDate(v.endsAt)?:v.endsAt)
 if(v.kind=="booking")StatementFact(t("নথিভুক্ত","Recorded"),t("নির্ধারিত চালকের সঙ্গে","With the assigned driver"))else StatementFact(t("প্রস্তাবের সংস্করণ","Offer version"),l.qty((v.revision?:v.offeredRevision)?.toDouble()))
 v.replacesBookingId?.let{StatementFact(t("আগের গ্রহণ","Replaces booking"),it)}}
}
