package com.zylod.wholesale.ui.account
import android.content.Context
import android.content.SharedPreferences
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
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.util.UUID

/** The opaque handoff is process-local; a re-open from the verified document recovers
 * its original support key. Persistent state contains only support ID/key and locale, never the TIN or file. */
@Composable internal fun TaxDocHelpScreen(key:String,onBack:(()->Unit)?){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val store=ZylodApp.instance.securePrefs
 fun owned()=TaxSupportHandoff.resolve(key,ServerConfig.cached(ctx),SessionManager.token())
 var ref by remember(key){mutableStateOf(owned())}
 DisposableEffect(key){val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val o=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")ref=owned()};store.registerOnSharedPreferenceChangeListener(o);cfg.registerOnSharedPreferenceChangeListener(o);onDispose{store.unregisterOnSharedPreferenceChangeListener(o);cfg.unregisterOnSharedPreferenceChangeListener(o)}}
 val binding=ref;val slot=remember(binding){binding?.let{"tax_help_v1_"+contactDigest(it.origin,it.owner+":"+it.profile+":"+it.doc)}};var pending by remember(slot){mutableStateOf<TaxHelpPending?>(null)}
 var issue by remember(slot){mutableStateOf<String?>(null)};var ready by remember(slot){mutableStateOf(false)};var busy by remember(slot){mutableStateOf(false)};var status by remember(slot){mutableStateOf<String?>(null)}
 val scope=rememberCoroutineScope();val api=remember(binding){binding?.let{b->reviewedOwnerWire(b.origin,b.token){owned()==b}.create(TaxHelpApi::class.java)}}
 fun persist(f:TaxHelpPending)=slot!=null&&binding!=null&&owned()==binding&&runCatching{store.edit().putString(slot,ApiClient.json.encodeToString(TaxHelpPending.serializer(),f)).commit()}.getOrDefault(false)
 suspend fun checkTicket(f:TaxHelpPending){val b=binding?:return;val id=f.ticketId?:return;val r=api?.read(id)?:return;if(owned()!=b)return;val row=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.id==id&&it.data.supplierId==b.profile}?.data;status=row?.status;issue=if(row==null)"read"else null}
 LaunchedEffect(slot){val b=binding?:return@LaunchedEffect;val k=slot?:return@LaunchedEffect;try{val f=store.getString(k,null)?.let{ApiClient.json.decodeFromString(TaxHelpPending.serializer(),it)};if(owned()!=b)return@LaunchedEffect;pending=f;ready=true;if(f?.ticketId!=null){busy=true;checkTicket(f)}}catch(e:CancellationException){throw e}catch(_:Exception){issue="read"}finally{busy=false}}
 val bn=pending?.bengali?:(l==ZylodLanguage.Bengali);val body=binding?.let{taxHelpMessage(it.doc,bn)}
 val action=when{binding==null||!ready->t("ফিরে যান","Back");pending?.ticketId!=null->t("বর্তমান অবস্থা আবার পড়ুন","Refresh ticket status");pending!=null->t("একই টিকিটের মূল জমা আবার পাঠান","Retry identical ticket filing");else->t("এই টিকিট জমা দিন","File this ticket")}
 AuthReferenceFrame(t("টিকিট জমা","Submit support ticket"),onBack,action,{
 val b=binding;val a=api;if(b==null||a==null||!ready){onBack?.invoke()}else if(!busy&&owned()==b&&body!=null){busy=true;scope.launch{try{val f=pending?:TaxHelpPending(UUID.randomUUID().toString(),bn);if(f.ticketId!=null){checkTicket(f);return@launch};if(!persist(f)){issue="storage";return@launch};pending=f;val r=a.submit(f.key,body);if(owned()!=b)return@launch
 val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.supplierId==b.profile&&it.data.id.isNotBlank()&&it.data.id==it.filingReceipt.id&&it.data.subject==body.subject&&it.data.description==body.description&&it.filingReceipt.category=="account"&&it.filingReceipt.priority=="medium"};if(got==null){issue="unknown";return@launch};val confirmed=f.copy(ticketId=got.data.id);if(persist(confirmed)){pending=confirmed;status=got.data.status;issue=null}else issue="storage"
 }catch(e:CancellationException){throw e}catch(_:Exception){issue="unknown"}finally{busy=false}}}
 },enabled=!busy,busy=busy){
 if(binding==null||body==null)Text(t("আগের নথি বা সেশন এখন সক্রিয় নয়। নথি থেকে আবার খুলুন।","This document or session is no longer active. Open help from the document again."))
 else{Text(if(pending?.ticketId!=null)t("টিকিটের মূল রেফারেন্স","Original ticket reference")else t("জমা দেওয়ার আগে দেখুন","Review before filing"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("tax-support-draft"))
 ProfileCard{ProfileFact(t("নথি","Document"),binding.doc);Text(body.subject);Text(body.description);pending?.ticketId?.let{ProfileFact(t("টিকিট","Ticket"),it)};status?.let{ProfileFact(t("বর্তমান টিকিট অবস্থা","Current ticket status"),when(it){"open"->t("খোলা","Open");"in_progress"->t("চলমান","In progress");"closed"->t("বন্ধ","Closed");"resolved"->t("নিষ্পত্তি নথিভুক্ত","Resolution recorded");else->t("অন্য নথিভুক্ত অবস্থা","Other recorded status")})}}
 Text(t("শুধু এই রেফারেন্স ও দেখানো বার্তা অভ্যন্তরীণ সহায়তায় যাবে। টিআইএন বা সনদের ফাইল পাঠানো হবে না।","Only this reference and the displayed message go to internal support; no TIN or certificate file is attached."));if(issue!=null||pending!=null&&pending?.ticketId==null)Text(t("ফল যাচাই না হলে নতুন টিকিট তৈরি করবেন না। একই জমা আবার পাঠালে একই মূল রেফারেন্স ব্যবহৃত হবে।","If the result is uncertain, do not create a new ticket. An explicit retry uses the identical original filing key."))}
 }
}
