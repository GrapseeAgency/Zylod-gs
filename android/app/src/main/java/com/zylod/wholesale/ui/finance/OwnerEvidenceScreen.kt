package com.zylod.wholesale.ui.finance

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*

private fun evidenceLabel(s:String,l:ZylodLanguage)=when(s){
 "no_reference_recorded"->l.choose("রেফারেন্স নথিভুক্ত নেই","No reference recorded")
 "manual_report_waiting_review"->l.choose("জমা দেওয়া রেফারেন্স যাচাই অপেক্ষমাণ","Submitted reference awaits review")
 "manual_report_rejected"->l.choose("জমা দেওয়া রেফারেন্স গৃহীত হয়নি","Submitted reference was rejected")
 "manual_report_accepted"->l.choose("জমা দেওয়া রেফারেন্স গৃহীত","Submitted reference was accepted")
 "gateway_failure_recorded"->l.choose("গেটওয়ের ব্যর্থতার ঘটনা নথিভুক্ত","Gateway failure event recorded")
 "gateway_success_recorded"->l.choose("গেটওয়ের সফলতার ঘটনা নথিভুক্ত","Gateway success event recorded")
 "failure_source_unconfirmed"->l.choose("ব্যর্থতার উৎস নিশ্চিত নয়","Failure source is unconfirmed")
 else->l.choose("শুধু অবস্থা নথিভুক্ত","Only a status is recorded")
}
private fun recordedState(s:String,l:ZylodLanguage)=when(s){
 "pending"->l.choose("অপেক্ষমাণ","Pending");"failed"->l.choose("ব্যর্থ","Failed");"success"->l.choose("সফল হিসেবে নথিভুক্ত","Recorded successful")
 "processed"->l.choose("প্রক্রিয়াকৃত","Processed");"paid"->l.choose("পরিশোধিত হিসেবে নথিভুক্ত","Recorded paid");"unpaid"->l.choose("অপরিশোধিত","Unpaid")
 "partial"->l.choose("আংশিক","Partial");"refunded"->l.choose("ফেরত হিসেবে নথিভুক্ত","Recorded refunded")
 else->l.choose("অন্যান্য নথিভুক্ত অবস্থা","Other recorded status")
}
@Composable private fun EvidenceTitle(text:String,id:String){Text(text,Modifier.testTag(id),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
/** Label/value widths follow the supplied statement, but both wrap at large font scale. */
@Composable internal fun EvidenceFact(label:String,value:String){
 Row(Modifier.fillMaxWidth().padding(horizontal=10.dp,vertical=8.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
    Text(label,Modifier.weight(.85f),style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
    Text(value,Modifier.weight(1.4f),textAlign=TextAlign.End,fontSize=13.sp,lineHeight=18.sp,fontWeight=FontWeight.SemiBold)
 }
}
@Composable internal fun EvidenceCard(content:@Composable ColumnScope.()->Unit){
 Surface(Modifier.fillMaxWidth(),shape=RoundedCornerShape(11.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
    Column(content=content)
 }
}
@Composable private fun RecordedField(label:String,value:String){
 Column(verticalArrangement=Arrangement.spacedBy(4.dp)){Text(label,style=MaterialTheme.typography.labelMedium,fontWeight=FontWeight.Bold)
    Surface(Modifier.fillMaxWidth(),shape=RoundedCornerShape(11.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
       Text(value,Modifier.padding(horizontal=12.dp,vertical=10.dp),style=MaterialTheme.typography.bodyMedium)
    }}
}
@Composable private fun StatusMark(text:String,glyph:String="Info"){
 Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(8.dp)){
    Surface(color=MaterialTheme.colorScheme.errorContainer,shape=RoundedCornerShape(20.dp)){
        Box(Modifier.size(60.dp),contentAlignment=Alignment.Center){Icon(ZylodIcons.glyph(glyph),null,Modifier.size(29.dp),tint=MaterialTheme.colorScheme.error)}
    }
    Text(text,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
 }
}

@Composable internal fun OwnerEvidenceScreen(view:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val labels=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val scope=remember(view,query){parseEvidenceScope(view,query)}
 val vm:OwnerEvidenceViewModel=viewModel(key="native-evidence-"+view){OwnerEvidenceViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 var section by remember(scope){mutableStateOf("record")}
 DisposableEffect(vm,scope){
    val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    // Older generic screens kept owner records in unscoped device preference keys.
    cfg.edit().remove(CreditCacheKeys.PENDING_PAYMENTS).remove(CreditCacheKeys.FAILED_PAYMENTS).remove(MoneyCacheKeys.REFUND_LEDGER).apply()
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token" || k=="native_base_url"){section="record";vm.enter(scope)}}
    auth.registerOnSharedPreferenceChangeListener(listener);cfg.registerOnSharedPreferenceChangeListener(listener);vm.enter(scope)
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(listener);cfg.unregisterOnSharedPreferenceChangeListener(listener);vm.leave()}
 }
 val a=s.attempt?.takeIf{vm.live()};val r=s.refund?.takeIf{vm.live()};val inDetail=s.selected!=null
 val title=when(view){"pending"->t("পেমেন্ট অপেক্ষমাণ","Pending payments");"failed"->t("পেমেন্ট ব্যর্থ","Failed payments");else->t("ওয়ালেটে রিফান্ড","Refunds to wallet")}
 val missing=t("নথিভুক্ত নেই","Not recorded")
 fun back(){when{section!="record"->section="record";inDetail && scope?.selected==null->vm.unselect();else->onBack?.invoke()}}
 BackHandler(inDetail && !s.busy){back()}
 fun again(){val selected=s.selected;if(selected!=null)vm.select(selected) else if(s.ready)vm.list() else vm.enter(scope)}
 fun primary(){when{
    s.problem=="login"->open("login","");s.problem=="scope"||s.problem=="denied"->back()
    s.problem!=null->again();section=="retry"||section=="refresh"->again();section!="record"->back()
    r!=null->open("my-wallet","");a!=null && view=="failed"->section="retry";a!=null->open("payment-history","")
    else->again()
 }}
 val action=when{ s.problem=="login"->t("প্রবেশ করুন","Sign in");s.problem=="scope"||s.problem=="denied"->t("ফিরে যান","Go back")
    s.problem!=null->t("আবার পড়ুন","Read again");section=="retry"||section=="refresh"->t("একই রেকর্ড আবার পড়ুন","Read this same record again")
    section!="record"->t("ফিরে যান","Go back");r!=null->t("ওয়ালেট দেখুন","View wallet")
    a!=null && view=="failed"->t("পুনঃচেষ্টার পর্যালোচনা","Review retry availability");a!=null->t("পেমেন্ট ইতিহাস","Payment history");else->t("আবার দেখুন","Refresh")
 }
 if(section=="proof" && a!=null){AttemptProofScreen(a){section="record"};return}
 key(view,section,s.selected){AuthReferenceFrame(title,::back,action,::primary,busy=s.busy){
    if(s.problem!=null){
        Text(when(s.problem){"scope"->t("এই লিংকের অর্ডার বা রেকর্ড ঠিক নয়। অন্য রেকর্ড দেখানো হবে না।","Invalid record or order link. No substitute record is shown.")
            "login"->t("নিজের রেকর্ড দেখতে প্রবেশ করুন।","Sign in to read your own records.");"denied"->t("এই রেকর্ড দেখার অনুমতি নেই।","You cannot view this record.")
            "missing"->t("নিজের নির্বাচিত রেকর্ডটি পাওয়া যায়নি।","The selected record was not found in your account.")
            "limited"->t("কিছুক্ষণ পরে একই রেকর্ড আবার পড়ুন।","Wait before reading the same record again.")
            else->t("ফল পড়া যায়নি। এটি লেনদেনের ব্যর্থতার প্রমাণ নয়। নতুন পেমেন্ট করবেন না।","Could not read the result. This does not mean the transaction failed. Do not make a new payment.")
        },Modifier.testTag("evidence-problem"))
    }
    if(vm.live() && s.ready && !inDetail){
        EvidenceTitle(if(view=="refund")t("ফেরত পাওয়া অর্থের বিবরণ","Refund register") else t("নিজের অর্ডারের পেমেন্ট রেকর্ড","Your order payment records"),"evidence-list-"+view)
        scope?.order?.let{EvidenceFact(t("নির্বাচিত অর্ডার","Selected order"),it)};scope?.ret?.let{EvidenceFact(t("নির্বাচিত রিটার্ন","Selected return"),it)}
        s.total?.let{EvidenceFact(t("মোট রেকর্ড","Matching records"),l.digits(it.toString()))}
        if(s.total==0)Text(t("এই বাছাইয়ে কোনো রেকর্ড নেই।","No matching records."),Modifier.testTag("evidence-empty"))
        s.attempts.forEachIndexed { index,x->AccountRow(x.orderNumber+" · "+labels.ledgerMoney(x.amount,x.currency),
            evidenceLabel(x.evidenceState,l)+" · "+x.id,"ReceiptLong","evidence-attempt-"+index){section="record";vm.select(x.id)} }
        s.refunds.forEachIndexed { index,x->AccountRow(x.returnNumber+" · "+labels.ledgerMoney(x.amount,x.currency),
            x.orderNumber+" · "+x.id,"ReceiptLong","evidence-refund-"+index){section="record";vm.select(x.id)} }
        if(s.next!=null)OutlinedButton(onClick={vm.list(true)},enabled=!s.busy,modifier=Modifier.testTag("evidence-more")){Text(t("আরও রেকর্ড","More records"))}
    }
    if(a!=null){
        val summary=recordedState(a.status,l);val evidence=evidenceLabel(a.evidenceState,l);val ref=a.transactionId?:missing
        when(section){
            "instructions"->{EvidenceTitle(t("নির্দেশনা ও রেফারেন্স","Instructions and reference"),"attempt-instructions")
                EvidenceCard{EvidenceFact(t("অর্ডার","Order"),a.orderNumber);EvidenceFact(t("গন্তব্য","Beneficiary"),t("এই রেকর্ডে যাচাইকৃত গন্তব্য নেই","No verified beneficiary on this record"))
                    EvidenceFact(t("রেফারেন্স","Reference"),ref);EvidenceFact(t("অবস্থা","Status"),summary)}
                Text(t("এটি আগের রেকর্ড। এখান থেকে টাকা পাঠাবেন না।","This is an existing record. Do not send money from here."))}
            "refresh","reason"->{EvidenceTitle(if(section=="reason")t("ব্যর্থতার কারণ","Reason for failure") else t("পেমেন্ট স্ট্যাটাস আবার দেখুন","Read payment status again"),"attempt-"+section)
                if(section=="refresh")StatusMark(summary)
                EvidenceCard{EvidenceFact(t("কারণ বা প্রমাণ","Reason or evidence"),evidence);HorizontalDivider()
                    EvidenceFact(t("অর্ডার","Order"),a.orderNumber);HorizontalDivider()
                    EvidenceFact(t("ব্যাংকের কারণ","Bank decline reason"),t("যাচাই করা হয়নি","Unverified"))}
                Text(t("অপেক্ষার সময় পেরোলেই ব্যর্থ নয়। একই রেকর্ড পুনরায় পড়লে নতুন চার্জ হয় না।","A timeout is not a failure. Re-reading the same record does not start a new charge."))
                if(section=="reason")AccountRow(t("অজানা ডেবিট হলে সহায়তা নিন","Help with an unrecognized debit"),null,"Info","attempt-help"){open("help-center","")}}
            "retry"->{EvidenceTitle(t("পুনঃচেষ্টার পর্যালোচনা","Retry review"),"attempt-retry")
                EvidenceCard{EvidenceFact(t("পূর্ব পেমেন্ট","Original attempt"),a.id);EvidenceFact(t("নতুন মাধ্যম","New method"),t("নির্বাচিত নয়","Not selected"))
                    EvidenceFact(t("অঙ্ক","Amount"),labels.ledgerMoney(a.amount,a.currency));EvidenceFact(t("স্বয়ংক্রিয় পুনঃচেষ্টা","Automatic retry"),t("চালু নয়","Not available"))}
                Text(t("এই রেকর্ডে পুনরায় চার্জ করার অনুমোদন নেই। মূল অবস্থা আবার পড়তে পারবেন।","This record does not authorize another charge. Check the original status instead."))}
            else->{Column(Modifier.fillMaxWidth().testTag("attempt-record"),verticalArrangement=Arrangement.spacedBy(12.dp)){
                if(a.status=="failed"){
                    Text(t("এই পেমেন্টটি সম্পন্ন হয়নি","This payment did not complete"),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    StatusMark(summary,"Warning")
                    Text(t("নিশ্চিত করার আগে তথ্য ও পরিণতি যাচাই করুন।","Review the details and consequences before proceeding."),style=MaterialTheme.typography.bodySmall)
                    RecordedField(t("অর্ডার","Order"),a.orderNumber);RecordedField(t("পরিমাণ","Amount"),labels.ledgerMoney(a.amount,a.currency))
                    RecordedField(t("অবস্থা","Recorded result"),evidence);RecordedField(t("রেফারেন্স","Reference"),ref)
                    AccountRow(t("অজানা ডেবিট হলে","Unrecognized debit"),t("সহায়তা নিন","Get help"),"Info","attempt-help"){open("help-center","")}
                }else{
                    StatusMark(if(a.status=="pending")t("পেমেন্ট যাচাই হচ্ছে","Payment is being checked") else summary,if(a.status=="pending")"Schedule" else "Info")
                    EvidenceCard{EvidenceFact(t("অর্ডার","Order"),a.orderNumber);HorizontalDivider()
                        EvidenceFact(t("পরিমাণ","Amount"),labels.ledgerMoney(a.amount,a.currency));HorizontalDivider()
                        EvidenceFact(t("রেফারেন্স","Reference"),ref);HorizontalDivider();EvidenceFact(t("বর্তমান প্রমাণ","Current evidence"),evidence)}
                }
               }
                if(view=="failed"){AccountRow(t("ব্যর্থতার কারণ","Reason for failure"),null,"Info","attempt-open-reason"){section="reason"}
                    if(a.submittedAt!=null || a.evidenceState.startsWith("manual_report_"))AccountRow(t("দাখিলকৃত প্রমাণ","Filed evidence"),null,"ReceiptLong","attempt-open-proof"){section="proof"}}
                else{AccountRow(t("নির্দেশনা ও রেফারেন্স","Instructions and reference"),null,"Info","attempt-open-instructions"){section="instructions"}
                    AccountRow(t("পেমেন্ট প্রমাণ","Payment evidence"),null,"ReceiptLong","attempt-open-proof"){section="proof"}}
                AccountRow(t("পেমেন্ট স্ট্যাটাস আবার দেখুন","Read payment status again"),a.id,"Refresh","attempt-open-refresh"){section="refresh";vm.select(a.id)}
                AccountRow(t("অর্ডার দেখুন","View order"),a.orderNumber,"ReceiptLong","attempt-open-order"){open("order-detail","orderId="+Uri.encode(a.orderId))}
            }
        }
    }
    if(r!=null){
        val e=r.externalTransferEvidence
        when(section){
            "credit"->{EvidenceTitle(t("ফেরত যোগ হওয়ার তথ্য","Refund credit information"),"refund-credit")
                EvidenceCard{EvidenceFact(t("কীভাবে","Method"),labels.paymentMethod(r.method)?:r.method);EvidenceFact(t("ওয়ালেট","Wallet"),t("মিলে যাওয়া পোস্টিং নিশ্চিত নয়","No matching wallet posting confirmed"))
                    EvidenceFact(t("পরিমাণ","Amount"),labels.ledgerMoney(r.amount,r.currency));EvidenceFact(t("রেফারেন্স","Reference"),r.reference.ifBlank{missing})}
                Text(t("একই অঙ্ক বা সময়ের ওয়ালেট এন্ট্রি এই ফেরতের প্রমাণ নয়।","A wallet entry with the same amount or time does not prove it belongs to this refund."))}
            "arrival"->{EvidenceTitle(t("রিফান্ডের বর্তমান অবস্থা","Current refund status"),"refund-arrival");StatusMark(recordedState(r.status,l))
                EvidenceCard{EvidenceFact(t("রিটার্ন","Return"),r.returnNumber);EvidenceFact(t("ট্রান্সফারের প্রমাণ","Transfer evidence"),if(e==null)t("মিলে যাওয়া নথি নেই","No matching record") else t("কর্মকর্তার নথিভুক্ত বিবৃতি","Operator attestation"))
                    e?.let{EvidenceFact(t("ট্রান্সফারের রেফারেন্স","Attested reference"),it.reference);EvidenceFact(t("নথিভুক্ত নিষ্পত্তি (ঢাকা)","Recorded settlement (Dhaka)"),labels.orderDate(it.settledAt)?:missing)}
                    EvidenceFact(t("প্রাপকের হিসাবে পৌঁছানো","Beneficiary bank arrival"),t("স্বাধীনভাবে নিশ্চিত নয়","Not independently confirmed"))}
                OutlinedButton(onClick={vm.select(r.id)},enabled=!s.busy){Text(t("এই রেকর্ড আবার দেখুন","Refresh this record"))}}
            else->{EvidenceTitle(t("ফেরত পাওয়া অর্থের বিবরণ","Recorded refund details"),"refund-record")
                EvidenceCard{Column(Modifier.padding(12.dp)){Text(t("রিফান্ড","Refund"));Text(labels.ledgerMoney(r.amount,r.currency),color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)}}
                EvidenceCard{EvidenceFact(t("অর্ডার","Order"),r.orderNumber);EvidenceFact(t("রিটার্ন","Return"),r.returnNumber);EvidenceFact(t("গন্তব্য","Destination"),t("ওয়ালেট বা ব্যাংকে প্রাপ্তি নিশ্চিত নয়","Wallet or bank receipt not confirmed"));EvidenceFact(t("অবস্থা","Status"),recordedState(r.status,l))}
                AccountRow(t("ফেরত যোগ হওয়ার তথ্য","Refund credit information"),null,"ReceiptLong","refund-open-credit"){section="credit"}
                AccountRow(t("রিফান্ডের বর্তমান অবস্থা","Current refund status"),null,"Info","refund-open-arrival"){section="arrival"}
                AccountRow(t("অর্ডার দেখুন","View order"),r.orderNumber,"ReceiptLong","refund-open-order"){open("order-detail","orderId="+Uri.encode(r.orderId))}
            }
        }
    }
 }}
}
