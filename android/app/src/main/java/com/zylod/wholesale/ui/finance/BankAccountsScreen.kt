package com.zylod.wholesale.ui.finance

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalance
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.theme.LocalZylodLanguage

@Composable internal fun BankShelfRow(title:String,sub:String?,tag:String,action:()->Unit){
 val paint=Color(0xffc90019)
 Surface(onClick=action,modifier=Modifier.fillMaxWidth().heightIn(min=57.dp).testTag(tag),shape=RoundedCornerShape(13.dp),
     color=Color(0xfffffdfb),contentColor=Color(0xff211911),border=BorderStroke(1.dp,Color(0xffe6dfdb))){
    Row(Modifier.padding(horizontal=11.dp,vertical=9.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
        Surface(shape=RoundedCornerShape(8.dp),color=Color(0xfff6eee9)){
            Box(Modifier.size(34.dp),contentAlignment=Alignment.Center){Icon(Icons.Outlined.AccountBalance,null,tint=paint,modifier=Modifier.size(18.dp))}
        }
        Column(Modifier.weight(1f)){Text(title,fontSize=15.sp,fontWeight=FontWeight.Bold);if(sub!=null)Text(sub,fontSize=13.sp,color=Color(0xff6b6159))}
    }
 }
}
@Composable fun BankAccountsScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val lang=LocalZylodLanguage.current;val t=l::t
 val vm:BankAccountsViewModel=viewModel(key="bank-register:"+pageId){BankAccountsViewModel(ctx)}
 val state by vm.state.collectAsStateWithLifecycle()
 var detail by remember{mutableStateOf<String?>(null)};var action by remember{mutableStateOf<Pair<BankRefRow,BankAction>?>(null)};var choose by remember{mutableStateOf(false)}
 fun reset(){detail=null;action=null;choose=false}
 DisposableEffect(vm){
    val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
    cfg.edit().remove(FinanceCacheKeys.BANK_ACCOUNTS).apply() // never read or show the old unscoped bank snapshot
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){reset();vm.load()}}
    cfg.registerOnSharedPreferenceChangeListener(listener);sec.registerOnSharedPreferenceChangeListener(listener);vm.load()
    onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);sec.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val selected=state.rows.singleOrNull{it.id==detail}?.takeIf{vm.active()};val reviewed=action
 val back:()->Unit={if(action!=null)action=null else if(detail!=null)detail=null else if(choose)choose=false else onBack?.invoke()}
 BackHandler(action!=null||detail!=null||choose){back()}
 LaunchedEffect(state.confirmed){if(state.confirmed!=null)reset()}
 val unknown=t("নথিভুক্ত নেই","Not recorded")
 val notice=t("এগুলো আপনার সংরক্ষিত তথ্য। ব্যাংক যাচাই, টাকা পাঠানো বা উত্তোলনের অনুমোদন নয়।",
    "These are your saved references, not bank verification, a transfer, or authorization to withdraw.")
 Scaffold(containerColor=Color(0xfffbfaf9),contentColor=Color(0xff211911),topBar={
    StatementHeader(t("ব্যাংক অ্যাকাউন্ট","Bank accounts"),l,back)
 },bottomBar={if(vm.active()&&!state.busy&&state.issue==null&&!choose&&selected==null&&reviewed==null){
    Surface(color=Color(0xfffffdfb)){Column{HorizontalDivider();Button({openPage("add-bank-account","")},
        Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=14.dp,vertical=9.dp).heightIn(min=48.dp).testTag("bank-add"),
        shape=RoundedCornerShape(13.dp),colors=ButtonDefaults.buttonColors(containerColor=Color(0xffc90019))){Text(t("ব্যাংক যোগ করুন","Add bank reference"))}}}
 }}){pad->
  LazyColumn(Modifier.fillMaxSize().padding(pad).testTag("bank-reference-register"),contentPadding=PaddingValues(14.dp),verticalArrangement=Arrangement.spacedBy(9.dp)){
   when{
    state.busy->item{LinearProgressIndicator(Modifier.fillMaxWidth())}
    state.issue!=null->item{
        val msg=when(state.issue){
          BankIssue.Login->t("নিজের অ্যাকাউন্টে প্রবেশ করুন।","Sign in to your account.")
          BankIssue.Permission->t("এই অ্যাকাউন্টের তথ্য দেখার অনুমতি নেই।","You cannot read these records.")
          BankIssue.Limit->t("একটু পরে আবার দেখুন।","Too many reads. Try later.")
          BankIssue.Changed->t("নির্বাচিত রেকর্ড বদলেছে। বর্তমান তথ্য আবার দেখুন।","The selected record changed. Read it again.")
          BankIssue.Unconfirmed->t("ফল নিশ্চিত নয়। আবার না পাঠিয়ে তালিকা দেখুন।","The outcome is unconfirmed. Read the list rather than submitting again.")
          else->t("বর্তমান রেকর্ড পড়া যায়নি।","Could not read current references.")
        }
        StatementNotice(msg)
        Button({if(state.issue==BankIssue.Login)openPage("login","")else{reset();vm.load()}},Modifier.heightIn(min=48.dp).testTag("bank-retry")){
            Text(if(state.issue==BankIssue.Login)t("প্রবেশ করুন","Sign in")else t("আবার দেখুন","Read again"))}
    }
    !vm.active()->item{StatementNotice(t("অ্যাকাউন্ট বদলেছে। আবার দেখুন।","The account changed. Read again."))}
    reviewed!=null->item{
       val (row,what)=reviewed
       Text(if(what==BankAction.Remove)t("সরানোর আগে তথ্য দেখুন","Review removal")else t("পছন্দের রেকর্ড পর্যালোচনা","Review preferred reference"),fontSize=20.sp,fontWeight=FontWeight.Bold)
       StatementSection{StatementFact(t("ব্যাংক","Bank"),row.bankName?:unknown);StatementFact(t("নম্বর","Number"),row.accountNumber?.let(lang::digits)?:unknown)}
       StatementNotice(if(what==BankAction.Remove)t("শুধু এই রেকর্ডটি সরবে। ব্যাংক অ্যাকাউন্ট বন্ধ হবে না।","Only this reference is removed. This does not close a bank account.")else notice)
       Button({vm.change(row,what);action=null},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bank-confirm-action")){
          Text(if(what==BankAction.Remove)t("রেকর্ড সরান","Remove reference")else t("পছন্দের রেকর্ড বাছুন","Set preferred reference"))}
       OutlinedButton({action=null},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bank-cancel-action")){Text(t("বাতিল","Cancel"))}
    }
    selected!=null->{
       item{Text(t("সংরক্ষিত ব্যাংক তথ্য","Bank reference details"),fontSize=20.sp,fontWeight=FontWeight.Bold)}
       item{StatementSection{
         StatementFact(t("ব্যাংক","Bank"),selected.bankName?:unknown);StatementFact(t("অ্যাকাউন্টধারী","Account holder"),selected.accountHolderName?:unknown)
         StatementFact(t("আংশিক নম্বর","Masked number"),selected.accountNumber?.let(lang::digits)?:unknown)
         StatementFact(t("শাখা","Branch"),selected.branchName?:unknown);StatementFact(t("রাউটিং নম্বর","Routing number"),selected.routingNumber?.let(lang::digits)?:unknown)
       }}
       item{StatementNotice(notice)}
       if(!selected.isDefault)item{OutlinedButton({action=selected to BankAction.Prefer},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bank-review-preference")){Text(t("পছন্দের রেকর্ড হিসেবে বাছুন","Choose as preferred"))}}
       item{OutlinedButton({action=selected to BankAction.Remove},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bank-review-removal")){Text(t("রেকর্ড সরানোর পর্যালোচনা","Review removal"))}}
    }
    else->{
       item{Text(if(choose)t("পছন্দের রেকর্ড বাছুন","Select preferred reference")else t("সংরক্ষিত ব্যাংক অ্যাকাউন্ট","Saved bank references"),fontSize=20.sp,fontWeight=FontWeight.Bold)}
       if(state.rows.isEmpty())item{StatementNotice(t("কোনো ব্যাংক রেকর্ড নেই।","No bank references saved."))}
       items(state.rows,key={it.id}){row->BankShelfRow(row.bankName?:unknown,row.accountNumber?.let(lang::digits)?:unknown,"bank-row-"+row.id){
          if(choose&&!row.isDefault)action=row to BankAction.Prefer else detail=row.id}}
       if(!choose&&state.rows.isNotEmpty())item{
           val pref=state.rows.singleOrNull{it.isDefault}
           BankShelfRow(t("পছন্দের অ্যাকাউন্ট","Preferred reference"),pref?.bankName?:t("বাছাই করা নেই","Not selected"),"bank-choose-preferred"){choose=true}
       }
       item{StatementNotice(notice)}
    }
   }
  }
 }
}
