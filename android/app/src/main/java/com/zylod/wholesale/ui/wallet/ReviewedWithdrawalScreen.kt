package com.zylod.wholesale.ui.wallet

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import androidx.compose.foundation.shape.RoundedCornerShape
import com.zylod.wholesale.ui.finance.ledgerMoney
import com.zylod.wholesale.ui.finance.StatementLabels
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import java.math.BigDecimal

private fun railStatus(v:String,l:ZylodLanguage)=when(v){
    "all"->l.choose("সব","All"); "pending"->l.choose("অপেক্ষমাণ","Pending"); "processing"->l.choose("পর্যালোচনাধীন","Processing")
    "completed"->l.choose("সম্পন্ন হিসেবে নথিভুক্ত","Recorded complete"); "failed"->l.choose("ব্যর্থ হিসেবে নথিভুক্ত","Recorded failed")
    else->l.choose("অন্যান্য নথিভুক্ত অবস্থা","Other recorded status")
}
private fun destinationMethod(v:String,l:ZylodLanguage)=when(v.lowercase()){
    "bank","bank_transfer"->l.choose("ব্যাংক","Bank"); "bkash"->l.choose("বিকাশ","bKash"); "nagad"->l.choose("নগদ","Nagad")
    "upay"->l.choose("উপায়","Upay"); "rocket"->l.choose("রকেট","Rocket"); else->l.choose("অন্যান্য নথিভুক্ত মাধ্যম","Other recorded method")
}

@Composable internal fun ReviewedWithdrawalScreen(onBack:(()->Unit)?,open:(String,String)->Unit) {
    val ctx=LocalContext.current.applicationContext; val l=LocalZylodLanguage.current; val t=l::choose
    val labels=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
    val vm:WithdrawalViewModel=viewModel { WithdrawalViewModel(ctx) }; val s by vm.state.collectAsStateWithLifecycle()
    DisposableEffect(vm){
        val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
        cfg.edit().remove("native_payout_ledger_cache").apply()
        val observer=SharedPreferences.OnSharedPreferenceChangeListener { _,k -> if(k=="auth_token" || k=="native_base_url")vm.enter() }
        auth.registerOnSharedPreferenceChangeListener(observer);cfg.registerOnSharedPreferenceChangeListener(observer);vm.enter()
        onDispose { auth.unregisterOnSharedPreferenceChangeListener(observer);cfg.unregisterOnSharedPreferenceChangeListener(observer);vm.leave() }
    }
    val owner=s.owner?.takeIf { vm.live() }; val rail=s.rail
    val view=s.view?.takeIf { it.ownerId==owner && it.rail==rail }; val f=s.pending?.takeIf { it.owner==owner && it.rail==rail }
    val ack=s.receipt?.takeIf { f!=null }; val detail=s.detail?.takeIf { owner!=null && it.rail==rail }
    // Inputs deliberately do not survive account changes or Activity/process death.
    var page by remember(owner,rail){mutableStateOf("entry")}; var money by remember(owner,rail){mutableStateOf("")}
    var method by remember(owner,rail){mutableStateOf("")};var account by remember(owner,rail){mutableStateOf("")}
    var holder by remember(owner,rail){mutableStateOf("")};var bank by remember(owner,rail){mutableStateOf("")}
    var pick by remember(owner,rail){mutableStateOf(false)}
    var showFunds by remember(owner,rail){mutableStateOf(false)};var showStatus by remember(owner,rail){mutableStateOf(false)}
    var originalKey by remember(owner,rail){mutableStateOf<String?>(null)}
    val d=WithdrawalDestination.from(method,account,holder,bank)
    LaunchedEffect(f?.key) {
        if(f!=null && originalKey!=f.key){originalKey=f.key;method=f.method;money=BigDecimal.valueOf(f.poisha,2).toPlainString()}
    }
    LaunchedEffect(ack?.payoutId){if(ack!=null){account="";holder="";bank="";pick=false}}
    val currentPage=when {owner==null->"gate";ack!=null->"status";f!=null && page=="retry" && s.absent->"retry";f!=null->"resolve";else->page}
    fun back(){when(currentPage){
        "edit"->page="dest";"dest","review","archive","links"->page="entry";"filter","detail"->page="archive";"retry"->page="resolve"; else->onBack?.invoke()
    }}
    fun archive(){page="archive";vm.archive()}
    fun primary(){when(currentPage){
        "gate"->if(s.problem=="login")open("login","") else vm.enter()
        "entry"->if(view==null || s.problem=="stale")vm.refresh() else if(pick && d!=null)page="review" else page="dest"
        "dest"->if(d!=null){pick=true;page="entry"}else page="edit"
        "edit"->page="dest"
        "review"->if(d!=null)vm.file(money,d)
        "resolve"->vm.recover()
        "retry"->if(f!=null && d!=null)vm.file(BigDecimal.valueOf(f.poisha,2).toPlainString(),d)
        "status"->{page="entry";money="";method="";vm.finish()}
        else->back()
    }}
    val action=when(currentPage){
        "gate"->if(s.problem=="login")t("প্রবেশ করুন","Sign in") else t("আবার দেখুন","Try again")
        "entry"->if(view==null)t("আবার হিসাব দেখুন","Refresh wallet") else t("উত্তোলনের অনুরোধ","Request withdrawal")
        "dest"->if(d==null)t("গন্তব্য লিখুন","Enter destination") else t("নির্বাচন করুন","Select destination");"edit"->t("গন্তব্য পর্যালোচনা করুন","Review destination");"review"->t("আবেদন নিশ্চিত করুন","Confirm filing")
        "resolve"->t("মূল রসিদ যাচাই করুন","Check original receipt");"retry"->t("একই আবেদন নিশ্চিত করুন","Confirm this exact filing")
        else->t("ফিরে যান","Go back")
    }
    val enabled=when(currentPage){
        "entry"->view==null || s.contactVerified && view.amount(money)!=null; "dest"->s.contactVerified;"edit","retry"->s.contactVerified && d!=null
        "review"->s.contactVerified && d!=null && pick && view?.amount(money)!=null; "gate"->s.problem!="role";else->true
    }
    BackHandler(currentPage !in setOf("gate","entry")){back()}
    AuthReferenceFrame(t("টাকা তুলুন","Withdraw money"),::back,action,::primary,enabled=enabled,busy=s.busy,
        onMore=if(owner!=null && f==null)({page="links"}) else null){
        when(currentPage){
            "gate"->Text(when(s.problem){
                "login"->t("নিজের হিসাব দেখতে প্রবেশ করুন।","Sign in to view your own wallet.")
                "role"->t("এই অ্যাকাউন্টে উত্তোলনের আবেদন নেই।","Withdrawal filing is not available for this account.")
                else->if(s.busy)t("অ্যাকাউন্ট পড়া হচ্ছে…","Reading account…") else t("বর্তমান অ্যাকাউন্ট যাচাই করা যায়নি।","Could not verify the current account.")
            },Modifier.testTag("withdrawal-gate"))
            "entry"->{
                Heading(t("উপলভ্য ব্যালান্স থেকে উত্তোলন","Withdraw from available balance"),"withdrawal-entry")
                ProfileCard {
                    Text(t("উপলভ্য","Available"));Text(labels.ledgerMoney(view?.available,if(view?.state=="recorded")"BDT" else null),
                        style=MaterialTheme.typography.headlineSmall,color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("withdrawal-available"))
                }
                if(!s.contactVerified)Text(t("নতুন আবেদনের জন্য নিজের ইমেইল বা ফোন যাচাই করুন।","Verify your email or phone before filing a new request."))
                if(view?.state=="recorded" && s.contactVerified){
                    AuthReferenceField(t("পরিমাণ","Amount"),money,{money=it},"৳০.০০","withdrawal-amount",keyboard=KeyboardType.Decimal,
                        error=if(money.isNotBlank() && view.amount(money)==null)t("ন্যূনতম ৳৫০; উপলভ্য টাকার মধ্যে পূর্ণ পয়সায় লিখুন।","Enter at least BDT 50, in whole poisha, up to the available balance.") else null)
                    AccountRow(t("ব্যাংক অ্যাকাউন্ট","Bank account"),if(pick && d!=null)destinationMethod(d.method,l)+" · ••••"+l.digits(d.suffix) else t("ব্যাংক বা মোবাইল হিসাব বেছে নিন","Choose a bank or mobile account"),"AccountBalance","withdrawal-destination"){page="dest"}
                } else if(view?.state!="recorded")Text(when(view?.state){
                    "not_opened"->t("কোনো ওয়ালেট রেকর্ড নেই। এই পাতা খুললে ওয়ালেট তৈরি হয় না।","No wallet is recorded. Opening this page does not create one.")
                    "incompatible"->t("নথিভুক্ত মুদ্রা বাংলাদেশি টাকা নয়। কোনো রূপান্তর বা উত্তোলন হবে না।","This wallet is not denominated in BDT. No conversion or withdrawal is available.")
                    else->t("বর্তমান হিসাব ও আটকে রাখা টাকা যাচাই করা যায়নি। কোনো আবেদন পাঠানো হবে না।","Current wallet funds and holds have not been verified. A filing cannot be sent.")
                },Modifier.testTag("withdrawal-unavailable"))
            }
            "dest"->{
                Heading(t("উত্তোলনের গন্তব্য","Withdrawal destination"),"withdrawal-destination-step")
                ProfileCard{ProfileFact(t("হিসাব","Account"),d?.let{destinationMethod(it.method,l)+" · ••••"+l.digits(it.suffix)} ?: t("নির্বাচিত নেই","Not selected"))}
                ProfileCard{ProfileFact(t("যাচাই","Verification"),t("ব্যাংক দ্বারা যাচাইকৃত নয়","Not verified by a bank"))}
                AccountRow(if(d==null)t("নতুন গন্তব্য","New destination") else t("গন্তব্য বদলান","Change destination"),null,"AccountBalance","withdrawal-edit-destination"){page="edit"}
            }
            "edit","retry"->{
                Heading(if(currentPage=="retry")t("মূল গন্তব্য আবার মিলিয়ে নিন","Match the original destination") else t("গন্তব্যের তথ্য","Destination details"),"withdrawal-destination-editor")
                if(currentPage=="edit")withdrawalMethods.forEach { value->
                    Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=method==value,onClick={method=value;pick=false;account="";holder="";bank=""},modifier=Modifier.testTag("withdrawal-method-"+value));Text(destinationMethod(value,l))}
                } else ProfileFact(t("মূল মাধ্যম","Original method"),destinationMethod(f?.method.orEmpty(),l))
                if(method.isNotBlank()){
                    AuthReferenceField(t("হিসাব নম্বর","Account number"),account,{account=it;pick=false},"","withdrawal-account",password=true)
                    AuthReferenceField(t("হিসাবধারীর নাম","Account holder"),holder,{holder=it;pick=false},"","withdrawal-holder")
                    if(method=="bank")AuthReferenceField(t("ব্যাংকের নাম (ঐচ্ছিক)","Bank name (optional)"),bank,{bank=it;pick=false},"","withdrawal-bank")
                }
                ProfileFact(t("যাচাই","Verification"),t("ব্যাংক বা সেবাদাতা যাচাই করেনি","Not verified by a bank or provider"))
                Text(t("এটি আপনার দেওয়া গন্তব্য। আবেদন দাখিল করা আর টাকা পাঠানো এক নয়।","This is a destination you supply. Filing a request does not transfer funds."))
            }
            "review"->{
                Heading(t("উত্তোলনের পর্যালোচনা","Review withdrawal"),"withdrawal-review")
                ProfileCard{
                    ProfileFact(t("পরিমাণ","Amount"),labels.ledgerMoney(tradeAmount(money)?.toDouble(),"BDT"))
                    ProfileFact(t("ফি","Fee"),t("যাচাইকৃত ফি নেই","No verified fee"))
                    ProfileFact(t("গন্তব্য","Destination"),d?.let { destinationMethod(it.method,l)+" · ••••"+l.digits(it.suffix) } ?: t("নির্বাচিত নয়","Not selected"))
                    ProfileFact(t("নেট","Net payout"),t("নিশ্চিত নয়","Not confirmed"))
                }
                TextButton(onClick={showFunds=!showFunds},modifier=Modifier.heightIn(min=48.dp).testTag("withdrawal-review-funds")){Text(t("তহবিল ও হোল্ডের বিবরণ","Funds and holds breakdown"))}
                if(showFunds)ProfileCard{
                    ProfileFact(t("ক্রেতা হিসেবে আটকে আছে","Buyer holds"),labels.ledgerMoney(view?.buyerHeld,"BDT"))
                    ProfileFact(t("সরবরাহকারী হিসেবে আটকে আছে","Supplier holds"),labels.ledgerMoney(view?.supplierHeld,"BDT"))
                    ProfileFact(t("বর্তমানে উপলভ্য","Currently available"),labels.ledgerMoney(view?.available,"BDT"))
                };Text(t("নিশ্চিত করলে শুধু অপেক্ষমাণ আবেদন ও হোল্ড তৈরি হবে। ব্যাংক পেমেন্ট হবে না।","Confirming files a pending request and holds its amount. It does not make a bank payment."))
            }
            "resolve"->{
                Heading(t("মূল উত্তোলনের ফল যাচাই","Check the original withdrawal"),"withdrawal-recovery")
                ProfileFact(t("মূল গন্তব্য","Original destination"),"••••"+l.digits(f?.suffix.orEmpty()))
                Text(t("একই রসিদ পড়ে দেখুন। এই যাচাই কোনো নতুন আবেদন পাঠায় না।","Look up the same original receipt. This check never submits a new request."))
                if(s.absent && s.contactVerified)OutlinedButton(onClick={method=f?.method.orEmpty();page="retry"},modifier=Modifier.testTag("withdrawal-open-retry")){Text(t("মূল তথ্য দিয়ে একই আবেদন পর্যালোচনা","Review the same filing with original details"))}
            }
            "status"->if(ack!=null){
                Heading(t("উত্তোলনের অবস্থা","Withdrawal status"),"withdrawal-original")
                Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center){
                    Surface(color=MaterialTheme.colorScheme.errorContainer,shape=RoundedCornerShape(20.dp)){Box(Modifier.size(60.dp),contentAlignment=Alignment.Center){Icon(ZylodIcons.glyph("Info"),null,Modifier.size(28.dp),tint=MaterialTheme.colorScheme.error)}}
                }
                ProfileCard{ProfileFact(t("আবেদন","Original request"),ack.payoutId);ProfileFact(t("দাখিলের সময়","At filing"),railStatus(ack.status,l))
                    ProfileFact(t("বর্তমান অবস্থা","Current status"),detail?.let{railStatus(it.filing.status,l)} ?: t("নিশ্চিত নয়","Unconfirmed"))}
                Text(t("এটি আবেদনের রসিদ, টাকা পৌঁছানোর প্রমাণ নয়।","This is a filing receipt, not proof that money arrived."))
                AccountRow(t("লেনদেনের ইতিহাস","Transaction history"),null,"ReceiptLong","withdrawal-status-history"){open("transaction-history","")}
                TextButton(onClick={showStatus=!showStatus},modifier=Modifier.heightIn(min=48.dp)){Text(t("দাখিল ও বর্তমান হিসাবের বিবরণ","Original and current details"))}
                if(showStatus){ProfileCard{ProfileFact(t("দাখিলের পর হোল্ড","Held after filing"),labels.ledgerMoney(ack.onHoldAfter,"BDT"));ProfileFact(t("দাখিলের পর উপলভ্য","Available after filing"),labels.ledgerMoney(ack.availableAfter,"BDT"))};detail?.let{CurrentWithdrawal(it,l,labels)}}
                if(detail==null)OutlinedButton(onClick=vm::recover){Text(t("বর্তমান অবস্থা আবার পড়ুন","Read current status again"))}
            }
            "archive"->{
                Heading(t("উত্তোলনের আবেদনের ইতিহাস","Withdrawal filing history"),"withdrawal-archive")
                AccountRow(railStatus(s.filter,l),t("অবস্থা নির্বাচন","Choose status"),"ManageSearch","withdrawal-filter"){page="filter"}
                s.total?.let { ProfileFact(t("মোট রেকর্ড","Matching filings"),l.digits(it.toString())) }
                if(s.total==0 && !s.busy)Text(t("এই অবস্থায় কোনো আবেদন নেই।","No filings in this view."))
                s.records.forEachIndexed { n,row->AccountRow(railStatus(row.status,l),labels.ledgerMoney(row.amount,row.currency)+" · "+(labels.orderDate(row.submittedAt) ?: ""),"ReceiptLong","withdrawal-row-"+n){page="detail";vm.detail(row.id)} }
                if(s.next!=null)OutlinedButton(onClick={vm.archive(more=true)},enabled=!s.busy){Text(t("আরও পুরোনো আবেদন","Older filings"))}
                if(s.problem=="archive")OutlinedButton(onClick={vm.archive()},enabled=!s.busy){Text(t("আবার পড়ুন","Try again"))}
            }
            "filter"->withdrawalStatuses.forEach { value->AccountRow(railStatus(value,l),null,"ManageSearch","withdrawal-filter-"+value){page="archive";vm.archive(value)} }
            "detail"->if(detail!=null)CurrentWithdrawal(detail,l,labels) else Text(if(s.busy)t("বিবরণ পড়া হচ্ছে…","Reading filing…") else t("নির্বাচিত আবেদন পড়া যায়নি।","Could not read the selected filing."))
            "links"->{
                if(s.rails.size>1)s.rails.forEach { r->AccountRow(if(r=="buyer")t("ক্রেতার আবেদন","Buyer filings") else t("সরবরাহকারীর আবেদন","Supplier filings"),if(r==rail)t("নির্বাচিত","Selected") else null,"AccountBalanceWallet","withdrawal-rail-"+r){page="entry";vm.enter(r)} }
                AccountRow(t("লেনদেনের ইতিহাস","Transaction history"),null,"ReceiptLong","withdrawal-transactions"){open("transaction-history","")}
                AccountRow(t("ব্যাংক অ্যাকাউন্ট","Bank accounts"),t("সংরক্ষিত তথ্য, অনুমোদিত গন্তব্য নয়","Saved references, not approved beneficiaries"),"AccountBalance","withdrawal-bank-list"){open("bank-accounts","")}
                AccountRow(t("ব্যাংক অ্যাকাউন্ট যোগ","Add bank account"),null,"Add","withdrawal-bank-add"){open("add-bank-account","")}
                AccountRow(t("উত্তোলনের আবেদন","Withdrawal filings"),null,"ReceiptLong","withdrawal-open-archive"){archive()}
            }
        }
        when(s.problem){
            "stale"->{Text(t("ওয়ালেট বা হোল্ড বদলেছে। আবেদন নেওয়া হয়নি। নতুন হিসাব দেখে আবার সিদ্ধান্ত নিন।","Funds or holds changed. Nothing was filed. Review current funds before deciding again."));OutlinedButton(onClick={page="entry";vm.refresh()}){Text(t("বর্তমান হিসাব দেখুন","Review current funds"))}}
            "review","storage"->Text(t("আবেদনের পর্যালোচনা নিরাপদে রাখা যায়নি। কিছু পাঠানো হয়নি।","Could not retain the reviewed filing safely. Nothing was sent."))
            "different"->Text(t("মূল পরিমাণ বা গন্তব্য মেলেনি। কিছু পাঠানো হয়নি।","The original amount or destination did not match. Nothing was sent."))
            "unknown"->Text(t("দাখিল নিশ্চিত নয়। আলাদা আবেদন তৈরি করবেন না।","Filing is uncertain. Do not create a separate request."))
        }
    }
}
@Composable private fun Heading(text:String,tag:String){Text(text,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold,modifier=Modifier.testTag(tag))}
@Composable private fun CurrentWithdrawal(detail:WithdrawalDetail,l:ZylodLanguage,labels:StatementLabels){
    val t=l::choose;val row=detail.filing
    ProfileCard {ProfileFact(t("নির্বাচিত আবেদন","Selected filing"),row.id);ProfileFact(t("বর্তমান অবস্থা","Current status"),railStatus(row.status,l))
        ProfileFact(t("পরিমাণ","Amount"),labels.ledgerMoney(row.amount,row.currency));ProfileFact(t("মাধ্যম","Method"),destinationMethod(row.method,l))
        ProfileFact(t("দাখিলের তারিখ (ঢাকা)","Filed (Dhaka)"),labels.orderDate(row.createdAt) ?: t("নথিভুক্ত নেই","Not recorded"))}
    val e=detail.transferEvidence
    if(e!=null)ProfileFact(t("কর্মকর্তার নথিভুক্ত ট্রান্সফার রেফারেন্স","Operator-attested transfer reference"),e.reference)
    else Text(t("মিলে যাওয়া ট্রান্সফারের নথি নেই।","No matching transfer attestation is recorded."))
    Text(t("উপকারভোগীর হিসাবে টাকা পৌঁছানো স্বাধীনভাবে নিশ্চিত নয়।","Arrival in the beneficiary’s account is not independently verified."))
}
