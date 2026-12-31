package com.zylod.wholesale.ui.delivery
import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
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
import java.time.*

@Composable internal fun DatePreferenceScreen(order:String,onBack:()->Unit,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val t=l::t
 val vm:DatePreferenceViewModel=viewModel(key="order-wide-preference:"+order){DatePreferenceViewModel(ctx)};val st by vm.state.collectAsStateWithLifecycle()
 var date by remember(order){mutableStateOf("")};var window by remember(order){mutableStateOf("")};var note by remember(order){mutableStateOf("")};var invalid by remember{mutableStateOf(false)}
 var reviewed by remember(order){mutableStateOf<DateTerms?>(null)}
 fun reset(){date="";window="";note="";invalid=false;reviewed=null}
 DisposableEffect(vm,order){val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
  val listen=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){reset();vm.load(order)}}
  cfg.registerOnSharedPreferenceChangeListener(listen);sec.registerOnSharedPreferenceChangeListener(listen);vm.load(order)
  onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listen);sec.unregisterOnSharedPreferenceChangeListener(listen)}}
 val ready=vm.active(order);val pending=st.pending?.takeIf{ready};val orig=st.receipt?.takeIf{ready}
 val back:()->Unit={if(reviewed!=null)reviewed=null else onBack()};BackHandler(reviewed!=null){back()}
 fun period(s:String)=when(s){"morning"->t("সকাল","Morning");"afternoon"->t("বিকেল","Afternoon");else->t("অনিশ্চিত","Unconfirmed")}
 Scaffold(containerColor=Color(0xfffbfaf9),topBar={StatementHeader(t("অর্ডারের পছন্দের তারিখ","Order-wide date preference"),l,back)}){pad->
  key(reviewed!=null,orig?.id,pending!=null){Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
   StatementNotice(t("এটি পুরো অর্ডারের একটি অনুরোধ, চালকের বুক করা স্লট নয়। প্রযোজ্য সরবরাহকারীর ইনবক্সে যাবে। ডেলিভারির তারিখ বা ফি এখন বদলাবে না।","A preference for the whole order, not an assigned-driver appointment. Eligible suppliers will receive the request; no delivery date or fee is changed."))
   when{
    pending!=null->{StatementNotice(if(st.info=="not_found")t("মূল জমা এখনও নথিভুক্ত নেই। নতুন অনুরোধ পাঠাবেন না।","The original preference is not recorded yet. Do not send a new one.")else t("আগের অনুরোধের ফল নিশ্চিত নয়। শুধু মূল রসিদ যাচাই করুন।","The previous response was unconfirmed. Read only its original receipt."))
        PrefAction(t("মূল রসিদ দেখুন","Read original receipt"),"preference-recover",!st.busy){vm.recover(order)}}
    st.busy->LinearProgressIndicator(Modifier.fillMaxWidth())
    st.error!=null->{if(st.info=="not_filed")StatementNotice(t("এই অনুরোধটি নতুন করে নথিভুক্ত হয়নি। বর্তমান অর্ডারের অনুরোধ পড়ুন।","This filing was not recorded as a new request. Read the current order requests."))
       StatementProblem(st.error!!,l,{reset();vm.load(order)}){openPage("login","")}}
    !ready->StatementNotice(t("ক্রেতার অনুমতি যাচাই করা যায়নি।","Buyer access could not be verified."))
    orig!=null->{Text(t("পছন্দের তারিখ জমার মূল রসিদ","Original date-preference receipt"),Modifier.testTag("preference-filed"),fontSize=19.sp,fontWeight=FontWeight.Bold)
       StatementSection{StatementFact(t("অর্ডার","Order"),orig.orderNumber);StatementFact(t("মূল অনুরোধ","Original request"),orig.requestId)
       StatementFact(t("নির্বাচিত তারিখ","Original calendar date"),l.digitsForDate(orig.requestedCalendarDate));StatementFact(t("সময়","Window"),period(orig.window))
       orig.instructions?.let{StatementFact(t("নির্দেশনা","Instructions"),it)};StatementFact(t("জমার সময়ের অবস্থা","At filing"),t("অপেক্ষমাণ · নিশ্চিত নয়","Pending, not confirmed"))
       StatementFact(t("সরবরাহকারীর ইনবক্স নোটিশ","Supplier inbox notices"),l.qty(orig.noticeCount.toDouble()))}
       PrefAction(t("বর্তমান অনুরোধ পড়ুন","Read current requests"),"preference-current"){reset();vm.load(order)}}
    reviewed!=null->{val v=reviewed!!;Text(t("পছন্দের তারিখ পর্যালোচনা","Review preferred date"),fontSize=19.sp,fontWeight=FontWeight.Bold)
       StatementSection{StatementFact(t("অর্ডার","Order"),st.name?:order);StatementFact(t("তারিখ","Date"),l.digitsForDate(v.requestedDate));StatementFact(t("সময়","Time window"),period(v.window))
       v.instructions?.let{StatementFact(t("নির্দেশনা","Instructions"),it)}}
       PrefAction(t("অর্ডারের অনুরোধ পাঠান","Send order-wide preference"),"preference-send"){reviewed=null;vm.file(order,v)}
       PrefAction(t("সংশোধন করুন","Edit"),"preference-edit"){reviewed=null}}
    else->{StatementFact(t("অর্ডার","Order"),st.name?:order)
       if(st.canFile){
         OutlinedTextField(date,{if(it.length<=10){date=it;invalid=false}},Modifier.fillMaxWidth().testTag("preference-date"),label={Text(t("পছন্দের তারিখ","Preferred date"))},placeholder={Text("YYYY-MM-DD")},singleLine=true)
         listOf("morning","afternoon").forEach{v->OutlinedButton({window=v;invalid=false},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("preference-"+v)){RadioButton(window==v,null);Text(period(v),Modifier.weight(1f).padding(start=8.dp))}}
         OutlinedTextField(note,{if(it.length<=500)note=it},Modifier.fillMaxWidth().testTag("preference-note"),label={Text(t("নির্দেশনা (ঐচ্ছিক)","Optional instructions"))},minLines=2)
         if(invalid)StatementNotice(t("ঢাকার বর্তমান দিনের পরের বৈধ তারিখ ও সময় বাছুন।","Choose a real date after today in Dhaka, and a time window."))
         PrefAction(t("অনুরোধ পর্যালোচনা","Review request"),"preference-review"){val v=dateTerms(date,window,note,LocalDate.now(ZoneId.of("Asia/Dhaka")));if(v==null)invalid=true else reviewed=v}
       }else StatementNotice(when{st.info=="original_unavailable"->t("মূল রসিদ যাচাইয়ের সুবিধা অনুপলব্ধ। নতুন অনুরোধ পাঠানো যাবে না।","Original receipt checking is unavailable. A new request cannot be filed.")
        st.rows.any{it.status=="pending"}->t("একটি অনুরোধ অপেক্ষমাণ আছে। নতুন অনুরোধ জমা হবে না।","A request is already pending. Another will not be filed.")
        else->t("এই অর্ডারে পরিবর্তনের উপযুক্ত চালান নেই।","No shipment in this order is eligible for a date request.")})
       Text(t("তারিখ পরিবর্তনের অনুরোধ","Date request history"),fontWeight=FontWeight.Bold)
       if(st.legacyHistory)Text(t("এই সার্ভার সর্বশেষ ২০টি পর্যন্ত অনুরোধ দেখায়।","This server only provides the latest 20 requests."))
       if(st.rows.isEmpty())Text(t("কোনো অনুরোধ নেই।","No requests recorded."))
       st.rows.forEach{v->StatementSection{StatementFact(t("রেফারেন্স","Reference"),v.id);StatementFact(t("দেওয়া তারিখ","Submitted date"),v.originalDay()?.let(l::digitsForDate)?:t("নথিভুক্ত নেই","Not recorded"))
          StatementFact(t("সময়","Window"),period(v.window));StatementFact(t("বর্তমান অবস্থা","Current filing status"),when(v.status){"pending"->t("অপেক্ষমাণ","Pending");"approved"->t("অনুরোধ অনুমোদিত","Request approved");"rejected"->t("অনুরোধ প্রত্যাখ্যাত","Request declined");"cancelled"->t("বাতিল","Cancelled");else->t("অন্যান্য","Other")+": "+v.status})
          v.instructions?.let{StatementFact(t("নির্দেশনা","Instructions"),it)}}}
       if(st.historyError)StatementNotice(t("পুরোনো অনুরোধ লোড হয়নি। আগের ফল অপরিবর্তিত আছে।","Older requests could not be loaded. Earlier results are retained."))
       if(st.next!=null)PrefAction(t("পুরোনো অনুরোধ দেখুন","Show older requests"),"preference-older",!st.historyBusy){vm.older(order)}
    }
   }
  }}
 }}
private fun StatementLabels.digitsForDate(s:String)=if(!bn)s else s.map{if(it in '0'..'9')'০'+(it-'0')else it}.joinToString("")
@Composable private fun PrefAction(label:String,tag:String,enabled:Boolean=true,action:()->Unit){OutlinedButton(action,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag),enabled=enabled){Text(label)}}
