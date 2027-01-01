package com.zylod.wholesale.ui.seller

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/** No message, subject, company name or buyer contact is persisted. Recovery never repeats POST. */
@Composable internal fun StoreInquiryPanel(shop:PublicStore,origin:String,open:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val token=SessionManager.token()
 Text(t("দোকানে ব্যক্তিগত প্রশ্ন","Private question to the shop"),Modifier.testTag("shop-question-page"),fontWeight=FontWeight.Bold)
 ProfileFact(t("প্রাপক","Recipient"),shop.companyName)
 if(!shop.publicContact.canCurrentViewerInquire||token==null){Text(t("প্রশ্ন পাঠাতে ক্রেতা অ্যাকাউন্ট প্রয়োজন। প্রকাশ্য ফোন, মেসেঞ্জার বা ইমেইল প্রকাশিত নেই।","A buyer account is required. No account phone or email is published."),Modifier.testTag("shop-question-gate"))
    if(token==null)TextButton({open("login","")}){Text(t("প্রবেশ করুন","Sign in"))};return}
 val scope=rememberCoroutineScope();val prefs=ZylodApp.instance.securePrefs
 var active by remember(shop.id,origin,token){mutableStateOf(true)};DisposableEffect(shop.id,origin,token){active=true;onDispose{active=false}}
 fun live()=active&&SessionManager.token()==token&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 val wire=remember(origin,token,shop.id){reviewedOwnerWire(origin,token){live()}};val api=remember(wire){wire.create(StoreInquiryApi::class.java)}
 var owner by remember(wire){mutableStateOf<String?>(null)};var waiting by remember(wire){mutableStateOf(true)};var issue by remember(wire){mutableStateOf<String?>(null)}
 var frozen by remember(wire){mutableStateOf<OriginalQuestionKey?>(null)};var original by remember(wire){mutableStateOf<QuestionOriginal?>(null)};var missing by remember(wire){mutableStateOf(false)}
 var subject by remember(wire){mutableStateOf("")};var message by remember(wire){mutableStateOf("")};var type by remember(wire){mutableStateOf("pre_order")};var preview by remember(wire){mutableStateOf<NamedQuestion?>(null)}
 val keyName={id:String->"zylod_shop_question_"+contactDigest(origin,contactDigest(id,shop.id))}
 suspend fun read(f:OriginalQuestionKey){
    if(!live())return
    frozen=f;waiting=true;issue=null;missing=false;original=null
    try{val r=api.original(f.key,f.shop);if(!live())return;original=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
      val absent=if(r.code()==404)runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()else null
      missing=absent=="INQUIRY_ORIGINAL_NOT_FOUND";if(original==null&&!missing)issue="original"
    }catch(e:CancellationException){throw e}catch(_:Exception){if(live())issue="original"}finally{if(live())waiting=false}
 }
 suspend fun enter(){
    waiting=true;issue=null
    try{val r=wire.create(CurrentProfileApi::class.java).profile();if(!live())return
      val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()&&it.data.userType=="buyer"}?.data?:error("role")
      owner=p.id;val raw=prefs.getString(keyName(p.id),null)
      if(raw!=null){val f=ApiClient.json.decodeFromString(OriginalQuestionKey.serializer(),raw);require(f.valid()&&f.buyer==p.id&&f.shop==shop.id);read(f)}else waiting=false
    }catch(e:CancellationException){throw e}catch(_:Exception){if(live()){issue="scope";waiting=false}}
 }
 LaunchedEffect(wire){enter()}
 val f=frozen;val ack=original?.takeIf{f?.matches(it)==true}
 fun reset(){val id=owner?:return;if(!live()||f==null||ack==null&&!missing||waiting)return
   val ok=runCatching{val k=keyName(id);val prior=ApiClient.json.decodeFromString(OriginalQuestionKey.serializer(),prefs.getString(k,null)?:return@runCatching false);prior==f&&prefs.edit().remove(k).commit()}.getOrDefault(false)
   if(ok){original=null;frozen=null;missing=false;preview=null;subject="";message="";issue=null}else issue="storage"
 }
 fun review(body:NamedQuestion,send:Boolean){
    val id=owner?:return;if(waiting||frozen!=null||!live()||!body.valid()||body.supplierId!=shop.id||send&&preview!=body)return
    waiting=true;issue=null
    scope.launch{try{
       val r=wire.create(PublicStoreApi::class.java).selected(shop.id);if(!live())return@launch
       val current=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(shop.id)&&it.data.companyName==shop.companyName&&it.data.publicContact.canCurrentViewerInquire}?.data
       if(current==null){preview=null;issue="changed";return@launch}
       if(!send){preview=body;return@launch}
       val op=OriginalQuestionKey.create(id,shop.id);val slot=keyName(id)
       val stored=runCatching{!prefs.contains(slot)&&prefs.edit().putString(slot,ApiClient.json.encodeToString(OriginalQuestionKey.serializer(),op)).commit()}.getOrDefault(false)
       if(!stored){issue="storage";return@launch};frozen=op;preview=null
       try{api.file(op.key,body)}catch(e:CancellationException){throw e}catch(_:Exception){/* original read below, never a second writer */}
       if(live()){subject="";message="";read(op)}
    }catch(e:CancellationException){throw e}catch(_:Exception){if(live())issue="read"}finally{if(live())waiting=false}}
 }
 if(waiting)LinearProgressIndicator(Modifier.fillMaxWidth())
 if(issue!=null)Text(when(issue){"changed"->t("দোকানের তথ্য বদলেছে; প্রশ্ন পাঠানো হয়নি।","Shop details changed. No inquiry was sent.");"storage"->t("আগের অনুরোধ নিরাপদে রাখা যায়নি। আগে মূলটি যাচাই করুন।","Recovery state could not be saved. Check the original first.");else->t("তথ্য যাচাই হয়নি। কোনো অনুরোধ নিজে থেকে আবার পাঠানো হবে না।","The record could not be verified. Nothing is automatically resent.")})
 when{
    f!=null->{if(ack!=null){Text(t("প্রশ্নের মূল রসিদ","Original inquiry receipt"),Modifier.testTag("shop-question-original"));ProfileFact(t("প্রশ্ন নম্বর","Inquiry ID"),ack.inquiryId);ProfileFact(t("দোকানের পরিচয়","Store ID"),ack.supplierProfileId);Text(t("প্রশ্ন নথিভুক্ত। উত্তর বা বার্তা পৌঁছানোর নিশ্চয়তা নয়।","Filed, not proof of delivery or a reply."))}
       else Text(if(missing)t("এই দোকান ও চাবিতে মূল রসিদ পাওয়া যায়নি।","No original receipt for this shop and key.")else t("শুধু আগের মূল রসিদ যাচাই করুন।","Look up the original only."),Modifier.testTag("shop-question-uncertain"))
       TextButton({scope.launch{read(f)}},enabled=!waiting){Text(t("মূল রসিদ পড়ুন","Read original"))}
       if(ack!=null||missing)TextButton(::reset,enabled=!waiting){Text(t("ভিন্ন প্রশ্ন শুরু করুন","Start a different inquiry"))}}
    owner==null->{if(!waiting)TextButton({scope.launch{enter()}}){Text(t("আবার পড়ুন","Read again"))}}
    preview!=null->{val b=preview!!;Text(t("পাঠানোর আগে পর্যালোচনা","Review before sending"),Modifier.testTag("shop-question-review"));ProfileFact(t("বিষয়","Subject"),b.subject);Text(b.message)
       Text(t("নিশ্চিত করলে এই দোকানের জন্য ব্যক্তিগত প্রশ্ন নথিভুক্ত হবে। কোনো অর্ডার বা কেনাকাটা হবে না।","Confirming files a private question for this shop. It does not place an order."))
       Button({review(b,true)},enabled=!waiting,modifier=Modifier.testTag("shop-question-send")){Text(t("এই দোকানে প্রশ্ন পাঠান","Send to this shop"))};TextButton({preview=null},enabled=!waiting){Text(t("সম্পাদনা","Edit"))}}
    else->{val labels=listOf(t("কেনার আগে","Before ordering"),t("বিশেষ অনুরোধ","Custom request"),t("অভিযোগ","Complaint"));shopQuestionTypes.forEachIndexed{i,k->Row{RadioButton(type==k,{type=k},enabled=!waiting);TextButton({type=k},enabled=!waiting){Text(labels[i])}}}
       OutlinedTextField(subject,{if(it.length<=160)subject=it},label={Text(t("বিষয়","Subject"))},modifier=Modifier.fillMaxWidth().testTag("shop-question-subject"))
       OutlinedTextField(message,{if(it.length<=2000)message=it},label={Text(t("প্রশ্ন","Question"))},modifier=Modifier.fillMaxWidth().testTag("shop-question-body"))
       val b=NamedQuestion(shop.id,type,subject.trim(),message.trim());Button({review(b,false)},enabled=b.valid()&&!waiting,modifier=Modifier.testTag("shop-question-preview")){Text(t("পর্যালোচনা করুন","Review inquiry"))}}
}
}
