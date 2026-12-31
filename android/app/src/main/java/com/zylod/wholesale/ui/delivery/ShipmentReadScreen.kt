package com.zylod.wholesale.ui.delivery

import android.content.Context
import android.content.SharedPreferences
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.finance.*
import kotlinx.coroutines.delay
import kotlin.math.*

/** Shipment-specific buyer reads. A scan is not a photo, signature, physical quantity
 * receipt, or missed attempt. A delivery-status route is never a financial command. */
@Composable fun ShipmentReadScreen(pageId:String,query:String,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val t=l::t
 val route=ShipmentRoute.parse(query);val tracking=pageId=="shipping-tracker";val chat=pageId=="delivery-chat";val proof=pageId=="delivery-proof"
 val arrangement=pageId=="missed-delivery"||pageId=="reschedule-delivery";val slots=pageId=="reschedule-delivery"
 if(arrangement&&route?.shipment!=null){ArrangementScreen(route,slots,onBack,openPage);return}
 if(proof&&route?.shipment!=null){DriverPhotoScreen(route,onBack,openPage);return}
 if(chat&&route?.shipment!=null){AssignedChatScreen(route,onBack,openPage);return}
 val vm:ShipmentReadViewModel=viewModel(key="native-shipment-archive:"+pageId){ShipmentReadViewModel(ctx)}
 val state by vm.state.collectAsStateWithLifecycle()
 var chosen by rememberSaveable(pageId,query){mutableStateOf<String?>(route?.shipment)};var panel by rememberSaveable(pageId,query){mutableStateOf("")}
 val now by produceState(SystemClock.elapsedRealtime(),state.readAt,tracking){if(tracking)while(true){value=SystemClock.elapsedRealtime();delay(5000)}}
 DisposableEffect(vm,route){
   val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
   val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){chosen=route?.shipment;panel="";vm.load(route,tracking)}}
   cfg.registerOnSharedPreferenceChangeListener(listener);sec.registerOnSharedPreferenceChangeListener(listener);vm.load(route,tracking)
   onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);sec.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val order=state.order?.takeIf{vm.current(it,route)}
 // For multi-supplier orders a missing shipment is a choice, never "the first".
 val leg=order?.subOrders?.let{rows->if(chosen==null)rows.singleOrNull() else rows.singleOrNull{it.id==chosen}}
 if(slots&&panel=="orderpref"&&order!=null){DatePreferenceScreen(order.id,{panel=""},openPage);return}
 if(arrangement&&order!=null&&leg!=null){ArrangementScreen(ShipmentRoute(order.id,leg.id),slots,{if(route?.shipment==null&&order.subOrders.size>1)chosen=null else onBack?.invoke()},openPage);return}
 if(proof&&order!=null&&leg!=null){DriverPhotoScreen(ShipmentRoute(order.id,leg.id),{if(route?.shipment==null&&order.subOrders.size>1)chosen=null else onBack?.invoke()},openPage);return}
 if(chat&&order!=null&&leg!=null){AssignedChatScreen(ShipmentRoute(order.id,leg.id),{if(route?.shipment==null&&order.subOrders.size>1)chosen=null else onBack?.invoke()},openPage);return}
 val e=if(tracking&&order!=null&&leg!=null)order.position(leg,state.live,max(0,now-state.readAt))else null
 fun next(page:String){if(order!=null&&leg!=null&&vm.current(order,route))openPage(page,ShipmentRoute(order.id,leg.id).query())}
 val back:()->Unit={if(panel.isNotBlank())panel="" else if(chosen!=null&&route?.shipment==null&&(order?.subOrders?.size?:0)>1)chosen=null else onBack?.invoke()}
 BackHandler(panel.isNotBlank()||chosen!=null&&route?.shipment==null&&(order?.subOrders?.size?:0)>1){back()}
 val unknown=t("নথিভুক্ত নেই","Not recorded");val trackTitle=t("লাইভ ডেলিভারি ম্যাপ","Live delivery map");val proofTitle=t("ডেলিভারির প্রমাণ","Delivery evidence");val missTitle=t("মিস হওয়া ডেলিভারি","Missed delivery");val chatTitle=t("ডেলিভারি চ্যাট","Delivery chat")
 val title=if(slots)t("ডেলিভারির সময় পরিবর্তন","Change delivery time")else when(panel){"map"->t("অবস্থানের বিস্তারিত","Position details");"events"->t("চালানের সময়রেখা","Shipment timeline")
  "proof"->t("প্রমাণ দেখুন","View evidence");"upload"->t("প্রমাণ যোগ করার অনুমতি","Proof upload availability");"reason"->t("মিস হওয়ার কারণ","Attempt details")
  "retry"->t("পুনরায় ডেলিভারি","Redelivery");"attachment"->t("বার্তার সংযুক্তি","Message attachment");"room"->t("ডেলিভারি চ্যাটের তথ্য","Delivery chat information");else->if(tracking)trackTitle else if(proof)proofTitle else if(chat)chatTitle else missTitle}
 Scaffold(containerColor=Color(0xfffbfaf9),contentColor=Color(0xff211911),topBar={StatementHeader(title,l,back)},bottomBar={
  if(leg!=null&&order!=null){Surface(color=Color(0xfffffdfb)){Column{HorizontalDivider();Box(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=14.dp,vertical=8.dp)){
     val action=if(panel.isNotBlank())t("ফিরে যান","Go back")else when{tracking->chatTitle;proof->t("প্রমাণ দেখুন","View evidence");chat->t("চ্যাটের তথ্য","Conversation information");else->t("নতুন সময়ের বিকল্প","New delivery time options")}
     StatementButton(action){if(panel.isNotBlank())panel="" else if(tracking)next("delivery-chat") else panel=if(proof)"proof" else if(chat)"room" else "retry"}
  }}}}
 }){pad-> key(panel,leg?.id){Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(14.dp).testTag("shipment-"+pageId),verticalArrangement=Arrangement.spacedBy(10.dp)){
  when{
   route==null->{StatementNotice(t("একটি অর্ডার বেছে নিন।","Choose an order first."));StatementButton(t("আমার অর্ডার","My orders")){openPage("buyer-orders","")}}
   state.loading->LinearProgressIndicator(Modifier.fillMaxWidth())
   order==null->StatementProblem(state.failure?:503,l,{vm.load(route,tracking)}){openPage("login","")}
   leg==null->{Text(t("চালান বেছে নিন","Choose a shipment"),fontSize=19.sp,fontWeight=FontWeight.Bold)
      StatementFact(t("অর্ডার","Order"),order.orderNumber)
      if(order.subOrders.isEmpty())StatementNotice(t("এই অর্ডারে কোনো চালান নথিভুক্ত নেই।","This order has no recorded shipments."))
      if(slots)DeliveryAction(t("পুরো অর্ডারের পছন্দের তারিখ জানান","Request an order-wide preferred date"),"window-preference"){panel="orderpref"}
      order.subOrders.forEach{s->DeliveryAction((s.supplier?.companyName?:unknown)+" · "+s.id,"shipment-choose-"+s.id){chosen=s.id;panel=""}}
   }
   else->{
    StatementSection{StatementFact(t("অর্ডার","Order"),order.orderNumber);StatementFact(t("চালান","Shipment"),leg.id)
       leg.supplier?.companyName?.takeIf(String::isNotBlank)?.let{StatementFact(t("সরবরাহকারী","Supplier"),it)}}
    if(panel=="events"){
       val scans=leg.scans();Text(t("নথিভুক্ত ঘটনা","Recorded events"),fontSize=18.sp,fontWeight=FontWeight.Bold)
       if(scans.isEmpty())StatementNotice(t("সময়সহ কোনো ট্র্যাকিং ঘটনা নেই। বর্তমান অবস্থাকে নতুন ঘটনা ধরা হয়নি।","No timed tracking event is recorded. The current status has not been turned into an event."))
       scans.forEach{s->StatementSection{StatementFact(t("ঘটনা","Event"),deliverStatus(s.status,l));StatementFact(t("সময় (ঢাকা)","Time (Dhaka)"),l.orderDate(s.trackedAt)?:unknown)
        s.location?.takeIf(String::isNotBlank)?.let{StatementFact(t("নথিভুক্ত স্থান","Recorded location"),it)};s.note?.takeIf(String::isNotBlank)?.let{Text(it,Modifier.padding(12.dp))}}}
    }else if(tracking){
       val x=e?:PositionEvidence(PositionKind.UNAVAILABLE);val p=x.ping
       val caption=when(x.kind){PositionKind.FRESH->t("সাম্প্রতিক অবস্থান","Recently reported position");PositionKind.STALE->t("সর্বশেষ জানা অবস্থান · লাইভ নয়","Last known position · not live")
        PositionKind.WAITING->t("নিযুক্ত চালকের অবস্থান এখনো আসেনি","Assigned driver has not reported a position");PositionKind.INACTIVE->t("সক্রিয় ডেলিভারি অবস্থান নেই","No active delivery position")
        else->t("অবস্থান যাচাই করা যায়নি","Position could not be verified")}
       Text(caption,fontSize=19.sp,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("shipment-position-"+x.kind.name.lowercase()))
       if(p!=null){CoordinateDiagram(p,x.destination)
          StatementSection{StatementFact(t("সর্বশেষ অবস্থান (অক্ষাংশ, দ্রাঘিমাংশ)","Last position (latitude, longitude)"),l.qty(p.lat)+", "+l.qty(p.lng))
             StatementFact(t("অবস্থানের সময় (ঢাকা)","Position recorded (Dhaka)"),l.orderDate(p.recordedAt)?:unknown)
             p.accuracy?.let{StatementFact(t("জিপিএস নির্ভুলতা","GPS accuracy"),l.qty(it)+t(" মিটার"," m"))}
             if(panel=="map")x.destination?.let{StatementFact(t("অর্ডারের গন্তব্য","Recorded order destination"),l.qty(it.lat)+", "+l.qty(it.lng))}
             x.route?.let{StatementFact(t("রুট-সেবার আনুমানিক সময়","Routing provider estimate"),l.qty(ceil(it.durationS!!/60))+t(" মিনিট"," min"))}}}
       else StatementNotice(t("সময়রেখা দেখুন। চালকের যাচাইকৃত অবস্থান ছাড়া ম্যাপ বা পৌঁছানোর সময় দেখানো হয় না।","Use the timeline. No map or arrival estimate is shown without a verified driver position."))
       DeliveryAction(t("চালানের সময়রেখা","Shipment timeline"),"shipment-timeline"){panel="events"}
       if(panel!="map")DeliveryAction(t("অবস্থানের বিস্তারিত","Position details"),"shipment-map"){panel="map"}
       DeliveryAction(t("আবার দেখুন","Refresh position"),"shipment-refresh"){vm.load(route,true)}
       if(panel.isBlank()){
            DeliveryAction(proofTitle,"shipment-open-proof"){next("delivery-proof")}
            DeliveryAction(missTitle,"shipment-open-attempt"){next("missed-delivery")}
            DeliveryAction(t("ফ্রেইট নথির অবস্থা","Freight carrier record status"),"shipment-freight"){next("freight-tracking")}
            DeliveryAction(t("চালানের পিকআপ পছন্দ","Shipment pickup preference"),"shipment-pickup"){next("pickup-point-selection")}
            DeliveryAction(t("পণ্য গ্রহণের গণনা","Record physical receipt"),"shipment-count"){next("delivery-confirmation")}
            DeliveryAction(t("অর্ডারের ব্যক্তিগত মতামত","Private order feedback"),"shipment-feedback"){next("order-feedback")}
       }
    }else if(chat){
       val assignment=state.live?.takeIf{it.orderNumber==order.orderNumber}?.legs?.singleOrNull{it.subOrderId==leg.id}
       when(panel){
         "room"->{StatementSection{StatementFact(t("চালান","Shipment"),leg.id)
           StatementFact(t("ক্রেতা","Buyer"),t("এই অর্ডারের ক্রেতা","Buyer for this order"))
           StatementFact(t("ডেলিভারি বরাদ্দ","Delivery assignment"),if(assignment!=null)t("সক্রিয় বরাদ্দ নথিভুক্ত","Active assignment recorded")else unknown)
           StatementFact(t("বার্তার অনুমোদিত কথোপকথন","Authorized message conversation"),unknown)}
           StatementNotice(t("অবস্থানের সংযোগ বার্তা পাঠানোর অনুমতি নয়। যোগাযোগের ব্যক্তিগত তথ্য দেখানো হয় না।","A location channel does not authorize messaging. Private contact details are not shown."))
           DeliveryAction(t("আলাদা সহায়তা টিকিট খুলুন","Open a separate support ticket"),"shipment-support"){if(vm.current(order,route))openPage("create-ticket","")}}
         "attachment"->{StatementNotice(t("অনুমোদিত ডেলিভারি কথোপকথন ও ব্যক্তিগত ফাইল জমার ব্যবস্থা নেই। কোনো ক্যামেরা, ছবি বা ফাইল নেওয়া হয়নি।","Without an authorized delivery conversation and private upload, no camera, photo or file is requested."))}
         else->{Text(t("এই চালানের জন্য বার্তা পাঠানো যাচ্ছে না","Messaging is unavailable for this shipment"),fontSize=19.sp,fontWeight=FontWeight.Bold)
           StatementNotice(t("ডেলিভারি চ্যাটের অনুমোদিত সংযোগ নেই। কোনো চালক বা সহায়তা প্রতিনিধিকে বার্তা পাঠানো হয়নি।","There is no authorized delivery conversation. No message was sent to a driver or support agent."))
           DeliveryAction(t("বার্তার সংযুক্তি","Message attachments"),"shipment-attachment"){panel="attachment"}
           DeliveryAction(t("চ্যাটের তথ্য","Conversation information"),"shipment-room"){panel="room"}}
       }
    }else if(proof){
       when(panel){
        "proof"->{Text(t("চালানের প্রমাণের রেকর্ড","Shipment evidence record"),fontSize=18.sp,fontWeight=FontWeight.Bold)
            StatementSection{StatementFact(t("প্রাপকের স্বাক্ষর","Recipient signature"),unknown);StatementFact(t("ডেলিভারি ছবি","Delivery photograph"),unknown)
               StatementFact(t("ক্রেতার আগের প্রাপ্তি নিশ্চিতকরণ","Recorded buyer confirmation"),if(leg.historicalReceipt())l.orderDate(leg.receiptConfirmedAt)?:unknown else unknown)}
            StatementNotice(t("ট্র্যাকিং ঘটনা বা ক্রেতার নিশ্চিতকরণ কোনো স্বাক্ষর বা ছবি নয়।","A tracking event or buyer confirmation is not a signature or photograph."))}
        "upload"->{StatementNotice(t("এই অ্যাকাউন্টের জন্য প্রমাণের ছবি জমা দেওয়ার অনুমোদিত ব্যবস্থা নেই। কোনো ছবি চাওয়া, তোলা বা পাঠানো হয়নি।",
                "No authorized delivery-evidence upload is available for this account. No image was requested, captured or uploaded."))}
        else->{StatementSection{StatementFact(t("নথিভুক্ত চালানের অবস্থা","Recorded shipment status"),deliverStatus(leg.status,l))
              StatementFact(t("ট্র্যাকিং নম্বর","Tracking number"),leg.trackingNumber?:unknown)}
            DeliveryAction(t("প্রমাণ দেখুন","View evidence"),"shipment-view-proof"){panel="proof"}
            DeliveryAction(t("প্রমাণ যোগ করার অনুমতি","Check upload availability"),"shipment-proof-upload"){panel="upload"};DeliveryAction(t("নথিভুক্ত চালানের ঘটনা","Recorded shipment events"),"shipment-timeline"){panel="events"}}
       }
    }else{
       val last=leg.scans().firstOrNull()
       if(panel=="retry"){
         StatementNotice(t("এই চালানের জন্য নিশ্চিত পুনরায় ডেলিভারির স্লট বা খরচ নথিভুক্ত নেই। কোনো নতুন বুকিং করা হয়নি।","No confirmed replacement slot or fee is recorded for this shipment. No booking was made."))
         // The existing request service is order-wide, never submit it for just this shipment.
         StatementFact(t("অনুরোধের পরিসর","Request scope"),t("সম্পূর্ণ অর্ডার","Whole order"))
         DeliveryAction(t("অর্ডারের পুনর্নির্ধারণ বিকল্প","Order rescheduling options"),"shipment-reschedule"){if(vm.current(order,route))openPage("reschedule-delivery","orderId="+order.id)}
       }else{
         Text(t("মিস হওয়ার ঘটনা নিশ্চিত নয়","Missed attempt not verified"),fontSize=18.sp,fontWeight=FontWeight.Bold)
         StatementNotice(t("কোনো চালান মিস হওয়ার কারণ বা প্রাপকের অনুপস্থিতি যাচাই করা যায়নি। সর্বশেষ ট্র্যাকিং ঘটনা আলাদা নথি।","Neither a missed-attempt reason nor recipient absence has been verified. The last tracking event is a separate record."))
         if(panel=="reason")StatementSection{StatementFact(t("মিসের কারণ","Recorded missed-attempt reason"),unknown)
             if(last!=null){StatementFact(t("সর্বশেষ ট্র্যাকিং ঘটনা","Last recorded tracking event"),deliverStatus(last.status,l));StatementFact(t("ঘটনার সময় (ঢাকা)","Event time (Dhaka)"),l.orderDate(last.trackedAt)?:unknown)}}
         else{DeliveryAction(t("মিস হওয়ার কারণ","Attempt details"),"shipment-attempt"){panel="reason"};DeliveryAction(t("পুনরায় ডেলিভারির বিকল্প","Redelivery options"),"shipment-redelivery"){panel="retry"}}
       }
    }
    if(panel.isBlank()&&route.shipment==null&&order.subOrders.size>1)DeliveryAction(t("অন্য চালান বাছুন","Choose a different shipment"),"shipment-change"){chosen=null}
   }
  }
 }}}
}
@Composable private fun DeliveryAction(text:String,tag:String,action:()->Unit){OutlinedButton(action,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag),shape=RoundedCornerShape(12.dp)){Text(text)}}
internal fun deliverStatus(s:String?,l:StatementLabels):String=when(s){
 "pending"->l.t("অপেক্ষমাণ","Pending");"confirmed"->l.t("নিশ্চিত","Confirmed");"packed"->l.t("প্যাক করা","Packed");"shipped"->l.t("পাঠানো হয়েছে","Shipped")
 "delivered"->l.t("সরবরাহ হয়েছে","Delivered");"returned"->l.t("ফেরত","Returned");"cancelled"->l.t("বাতিল","Cancelled")
 else->l.t("অবস্থা নিশ্চিত নয়","Status not confirmed")
}
/** A local coordinate diagram, never a road map. No map service receives either point. */
@Composable private fun CoordinateDiagram(driver:LivePing,dest:LivePlace?){
 val l=statementLabels()
 Surface(shape=RoundedCornerShape(12.dp),color=Color(0xffeff4ee)){
    Column(Modifier.fillMaxWidth().padding(12.dp)){Canvas(Modifier.fillMaxWidth().height(102.dp)){
      val cx=size.width/2;val cy=size.height/2
      for(i in 1..4){drawLine(Color(0xffd4dfd3),Offset(size.width*i/5,0f),Offset(size.width*i/5,size.height));drawLine(Color(0xffd4dfd3),Offset(0f,size.height*i/5),Offset(size.width,size.height*i/5))}
      val lat=dest?.let{it.lat-driver.lat}?:0.0;val lon=dest?.let{((it.lng-driver.lng+540)%360)-180}?:0.0
      val dy=lat;val dx=lon*cos(Math.toRadians(driver.lat));val f=max(abs(dx),abs(dy));val x=if(f==0.0)0f else (dx/f).toFloat()*minOf(cx*.62f,cy*.62f)
      val y=if(f==0.0)0f else (dy/f).toFloat()*minOf(cx*.62f,cy*.62f)
      if(dest!=null)drawCircle(Color(0xff187144),9.dp.toPx(),Offset(cx+x,cy-y))
      drawCircle(Color(0xffbf1727),6.dp.toPx(),Offset(cx-x,cy+y))
    };Text(l.t("অবস্থানচিত্র: লাল = চালক। ","Coordinate diagram: red = driver. ")+(if(dest==null)l.t("গন্তব্য নেই।","No recorded destination.")else l.t("সবুজ = অর্ডারের গন্তব্য।","Green = order destination."))+
       l.t(" এটি রাস্তার ম্যাপ নয়।"," Not a street map."),fontSize=12.sp)}
 }
}
