package com.zylod.wholesale.ui.finance

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.theme.LocalZylodLanguage

@Composable fun AddBankAccountScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val lang=LocalZylodLanguage.current;val t=l::t
 val vm:AddBankAccountViewModel=viewModel(key="native-bank-original:"+pageId){AddBankAccountViewModel(ctx)}
 val s by vm.state.collectAsStateWithLifecycle()
 var showNumber by remember { mutableStateOf(false) }
 DisposableEffect(vm){
    val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){showNumber=false;vm.load()}}
    cfg.registerOnSharedPreferenceChangeListener(listener);sec.registerOnSharedPreferenceChangeListener(listener);vm.load()
    onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);sec.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val back:()->Unit={if(s.review&&!s.busy)vm.backToForm()else onBack?.invoke()}
 BackHandler(enabled=s.review&&!s.busy){vm.backToForm()}
 val label:(BankField)->String={when(it){BankField.Bank->t("ব্যাংকের নাম","Bank name");BankField.Holder->t("অ্যাকাউন্টধারীর নাম","Account holder");
    BankField.Number->t("অ্যাকাউন্ট নম্বর","Account number");BankField.Branch->t("শাখা","Branch");BankField.Routing->t("রাউটিং নম্বর","Routing number")}}
 val noAuthority=t("এটি সংরক্ষিত রেফারেন্স। ব্যাংক যাচাই, তাৎক্ষণিক পেমেন্ট বা উত্তোলন হবে না।",
    "This saves a reference. It does not verify a bank account, make a payment or authorize a withdrawal.")
 val unavailable=t("নথিভুক্ত নেই","Not recorded")
 Scaffold(containerColor=Color(0xfffbfaf9),contentColor=Color(0xff211911),topBar={StatementHeader(t("ব্যাংক অ্যাকাউন্ট যোগ","Add bank reference"),l,back)},bottomBar={
    if(vm.active()&&s.receipt==null&&!s.pending&&s.issue !in setOf(BankFormIssue.Read,BankFormIssue.Disk,BankFormIssue.Login,BankFormIssue.Rejected)){
        Surface(color=Color(0xfffffdfb)){Column{HorizontalDivider();Button({if(s.review)vm.save()else{showNumber=false;vm.review()}},
         modifier=Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=14.dp,vertical=9.dp).heightIn(min=48.dp).testTag("bank-form-action"),
         enabled=!s.busy,shape=RoundedCornerShape(13.dp),colors=ButtonDefaults.buttonColors(containerColor=Color(0xffc90019))){
            Text(if(s.review)t("রেফারেন্স সংরক্ষণ করুন","Confirm save")else t("পর্যালোচনা করুন","Review reference"),fontWeight=FontWeight.Bold)
        }}}
    }
 }){pad->
    key(s.review,s.pending,s.receipt?.id){Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(15.dp).testTag("bank-reference-form"),
      verticalArrangement=Arrangement.spacedBy(10.dp)){
       if(s.busy)LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
       val receipt=s.receipt
       when{
        s.pending->{
            Text(t("আগের ব্যাংক রেফারেন্সের রসিদ","Original saved-reference receipt"),fontSize=20.sp,fontWeight=FontWeight.Bold)
            StatementNotice(when(s.issue){
                BankFormIssue.NotFound->t("রসিদ এখনো নথিভুক্ত নেই। ফল অনিশ্চিত; আবার জমা না দিয়ে পরে দেখুন।","No receipt is recorded yet. Do not resubmit; check the original later.")
                BankFormIssue.Conflict->t("রসিদের সঙ্গে অনুরোধ মিলছে না। নতুন করে জমা দেওয়া হয়নি।","The filing conflicts with the receipt. No new reference was submitted.")
                BankFormIssue.Login->t("আগের অ্যাকাউন্টে প্রবেশ করুন।","Sign in to the original account.")
                else->t("রসিদ খুঁজলে নতুন রেফারেন্স, পেমেন্ট বা উত্তোলন হবে না। নম্বর আবার দিতে হবে না।","Checking will not save another reference, make a payment, or withdraw money. Do not re-enter the number.")
            })
            Button({if(s.issue==BankFormIssue.Login)openPage("login","")else vm.recover()},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bank-original-receipt"),enabled=!s.busy){
                Text(if(s.issue==BankFormIssue.Login)t("প্রবেশ করুন","Sign in")else t("আগের রসিদ খুঁজুন","Read original receipt"))}
        }
        receipt!=null&&vm.active()->{
            Text(if(s.created==true)t("ব্যাংক রেফারেন্স সংরক্ষিত","Bank reference saved")else t("আগের রেকর্ড মিলে গেছে","Existing reference matched"),fontSize=20.sp,fontWeight=FontWeight.Bold)
            StatementSection{
                StatementFact(t("ব্যাংক","Bank"),receipt.bankName?:unavailable);StatementFact(t("আংশিক নম্বর","Masked number"),receipt.accountNumber?.let(lang::digits)?:unavailable)
                StatementFact(t("জমার সময় পছন্দের রেকর্ড","Preferred at filing"),if(receipt.preferredAtFiling)t("হ্যাঁ","Yes")else t("না","No"))
            }
            StatementNotice(noAuthority)
            Button({openPage("bank-accounts","")},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bank-open-records")){Text(t("বর্তমান তালিকা দেখুন","Open current references"))}
        }
        s.issue in setOf(BankFormIssue.Login,BankFormIssue.Read,BankFormIssue.Rejected,BankFormIssue.Disk)->{
            StatementNotice(when(s.issue){BankFormIssue.Login->t("অ্যাকাউন্টে প্রবেশ করুন।","Sign in to save a reference.")
             BankFormIssue.Rejected->t("সার্ভার তথ্য গ্রহণ করেনি। বর্তমান তথ্য দেখে আবার পূরণ করুন।","The server rejected these details. Review and enter the current details.")
             BankFormIssue.Disk->t("আগের রসিদের তথ্য যাচাই করা যায়নি। আবার দেখুন।","The saved filing could not be checked. Read it again.")
             else->t("বর্তমান তথ্য পড়া যায়নি।","Could not read current information.")})
            Button({if(s.issue==BankFormIssue.Login)openPage("login","")else vm.load()},Modifier.heightIn(min=48.dp)){Text(if(s.issue==BankFormIssue.Login)t("প্রবেশ করুন","Sign in")else t("আবার দেখুন","Read again"))}
        }
        vm.active()&&s.review->{
            Text(t("সংরক্ষণের আগে তথ্য দেখুন","Review before saving"),fontSize=20.sp,fontWeight=FontWeight.Bold)
            StatementSection{
                BankField.entries.forEach{field->val shown=when(field){BankField.Number->typedBankSuffix(s.form.accountNumber)?.let{"•••• "+lang.digits(it)}?:t("আংশিক নম্বর দেখানো যায়নি","No displayable suffix")
                  else->s.form.get(field).ifBlank{unavailable}};StatementFact(label(field),shown)}
                StatementFact(t("পছন্দের রেফারেন্স","Preferred reference"),if(s.form.isDefault)t("হ্যাঁ","Yes")else t("না","No"))
            }
            StatementNotice(noAuthority)
            OutlinedButton(vm::backToForm,Modifier.fillMaxWidth().heightIn(min=48.dp),enabled=!s.busy){Text(t("তথ্য সংশোধন করুন","Edit details"))}
        }
        vm.active()&&!s.busy->{
            Text(t("সংরক্ষণের জন্য ব্যাংক তথ্য দিন","Enter bank reference details"),fontSize=20.sp,fontWeight=FontWeight.Bold)
            BankField.entries.forEach{field->
                val optional=field==BankField.Branch||field==BankField.Routing
                Text(label(field)+(if(optional)t(" (ঐচ্ছিক)"," (optional)")else ""),fontSize=14.sp,fontWeight=FontWeight.Bold)
                OutlinedTextField(s.form.get(field),{vm.edit(field,it)},Modifier.fillMaxWidth().testTag("bank-field-"+field.name),singleLine=true,
                    shape=RoundedCornerShape(10.dp),isError=field in s.errors,
                    supportingText=if(field in s.errors)({Text(t("সম্পূর্ণ ও সঠিক তথ্য দিন।","Enter valid, complete details."))}) else null,
                    keyboardOptions=KeyboardOptions(keyboardType=if(field==BankField.Number)KeyboardType.Password else KeyboardType.Text),
                    visualTransformation=if(field==BankField.Number&&!showNumber)PasswordVisualTransformation()else VisualTransformation.None,
                    trailingIcon=if(field==BankField.Number)({TextButton({showNumber=!showNumber}){Text(if(showNumber)t("লুকান","Hide")else t("দেখুন","Show"))}})else null,
                    placeholder={Text(if(optional)t("প্রযোজ্য হলে","If applicable")else t("লিখুন","Enter details"))})
            }
            Row(Modifier.fillMaxWidth().heightIn(min=48.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                Checkbox(s.form.isDefault,vm::preferred);Text(t("পছন্দের রেফারেন্স হিসেবে রাখুন","Set as preferred saved reference"))
            }
            StatementNotice(noAuthority)
        }
       }
    }}
 }
}
