package com.zylod.wholesale.ui.wallet

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*

@Composable internal fun OwnerWalletScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,breakdown:Boolean){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val labels=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val vm:OwnerWalletViewModel=viewModel(key="owner-posted-wallet-"+breakdown){OwnerWalletViewModel(ctx,breakdown)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val prefs=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val o=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
  prefs.registerOnSharedPreferenceChangeListener(o);cfg.registerOnSharedPreferenceChangeListener(o);vm.load();onDispose{prefs.unregisterOnSharedPreferenceChangeListener(o);cfg.unregisterOnSharedPreferenceChangeListener(o);vm.leave()}}
 val v=s.data?.takeIf{vm.active()};var panel by rememberSaveable(v?.ownerId,breakdown){mutableStateOf("root")}
 fun back(){if(panel!="root")panel="root" else onBack?.invoke()};BackHandler(enabled=panel!="root"){back()}
 fun go(id:String,q:String=""){if(vm.active()&&s.issue==null&&!s.busy)openPage(id,q)}
 val title=if(breakdown)t("ব্যালান্সের বিস্তারিত","Balance details")else t("আমার ওয়ালেট","My wallet")
 val action=when{s.busy->t("পড়া হচ্ছে","Loading");s.issue=="login"->t("প্রবেশ করুন","Sign in");s.issue=="role"->t("ফিরে যান","Back");s.issue!=null||v==null->t("আবার চেষ্টা","Retry");panel!="root"->t("ফিরে যান","Back");breakdown->t("ওয়ালেটে ফিরুন","Return to wallet");else->t("ব্যালান্স বিস্তারিত","Balance details")}
 fun money(a:Double?,c:String?="BDT"):String=if(walletMinor(a)==null||c==null)t("যাচাই করা যায়নি","Not verified")else labels.ledgerMoney(a,c)
 val amountLabel=t("উপলভ্য ব্যালান্স","Available balance")
 AuthReferenceFrame(title,{back()},action,{when{s.issue=="login"->openPage("login","");s.issue=="role"->back();s.issue!=null||v==null->vm.load();panel!="root"->back();breakdown->if(onBack!=null)onBack()else go("my-wallet");else->go("balance-overview")}},enabled=!s.busy,busy=s.busy,onMore=if(v!=null&&s.issue==null&&panel=="root")({panel=if(breakdown)"types"else "actions"})else null){
  when{
   s.issue=="login"->Text(t("নিজের ওয়ালেট দেখতে প্রবেশ করুন।","Sign in to view your wallet."))
   s.issue=="role"->Text(t("এই ভূমিকায় ব্যক্তিগত বাণিজ্যিক ওয়ালেট নেই।","This role has no personal trade wallet."))
   s.issue!=null->{Text(t("ওয়ালেট লোড হয়নি","Wallet did not load"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("wallet-read-failure"));ProfileCard{
    ProfileFact(t("বার্তা","Message"),when(s.issue){"limited"->t("সাময়িক অনুরোধসীমা; পরে আবার পড়ুন","Read limit reached; try again later");"inconsistent"->t("হিসাবের তথ্য মেলেনি","The account figures could not be reconciled");else->t("ব্যালান্স যাচাই করা যাচ্ছে না","The balance cannot be verified")});ProfileFact(t("পেমেন্ট","Payment"),t("নিষ্ক্রিয়","Disabled"))}
    if(v!=null&&s.readAt!=null){val time=java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM,java.text.DateFormat.SHORT,java.util.Locale.forLanguageTag(l.code)).apply{timeZone=java.util.TimeZone.getTimeZone("Asia/Dhaka")}.format(java.util.Date(s.readAt!!));Text(t("শেষ সফল পাঠ (ঢাকা): ","Last read (Dhaka): ")+l.digits(time));Text(t("আগের উপলভ্য ব্যালান্স: ","Previous available balance: ")+money(v.availableBalance))}}
   v==null->Text(t("হিসাবের বর্তমান অবস্থা পড়া হচ্ছে…","Reading the current account…"))
   else->{val canMove=v.walletState=="recorded"&&!s.busy;val canReport=(canMove||v.walletState=="not_opened")&&!s.busy
    if(v.walletState!="recorded")Text(when(v.walletState){"not_opened"->t("ওয়ালেট খোলা হয়নি। শুধু এই পাতা দেখলে খোলা হয় না।","No wallet has been opened. Viewing this page does not open one.");"incompatible"->t("নথিভুক্ত মুদ্রা বাংলাদেশি টাকা নয়। টাকা রূপান্তর করা হয়নি।","The recorded currency is not BDT. No conversion was made.");else->t("ব্যালান্স ও হোল্ড মেলানো যায়নি। অর্থ সরানো বন্ধ।","Balance and holds could not be reconciled. Money movement is disabled.")},modifier=Modifier.testTag("wallet-state"))
    when{
     panel=="actions"->{Text(t("টাকা যোগ বা তোলা","Add or withdraw money"),fontWeight=FontWeight.Bold);WalletAction(t("টাকা যোগ","Add money"),"wallet-choose-add",canReport){go("add-money")};WalletAction(t("টাকা তোলা","Withdraw money"),"wallet-choose-withdraw",canMove){go("withdraw-money")};AccountRow(t("পদ্ধতি","Methods"),t("সংরক্ষিত ব্যাংক রেফারেন্স","Saved bank references"),"AccountBalance","wallet-select-bank"){go("bank-accounts")}}
     panel=="types"->{Text(t("ব্যালান্সের ধরন","Balance types"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("wallet-types"));ProfileCard{ProfileFact(amountLabel,money(v.availableBalance));ProfileFact(t("উত্তোলনের অপেক্ষমাণ হোল্ড: ক্রেতা","Buyer withdrawal holds"),money(v.buyerHeld));ProfileFact(t("উত্তোলনের অপেক্ষমাণ হোল্ড: সরবরাহকারী","Supplier withdrawal holds"),money(v.supplierHeld));ProfileFact(t("মোট উত্তোলন হোল্ড","Total withdrawal holds"),money(v.reservedForWithdrawal))}
      for((name,side) in listOf(t("ক্রেতার এসক্রো","Buyer escrow") to v.escrow.buyer,t("সরবরাহকারীর এসক্রো","Supplier escrow") to v.escrow.supplier)){Text(name,fontWeight=FontWeight.Bold);ProfileCard{WalletMeasure(t("আটকে আছে","Held"),side.held,l,labels);WalletMeasure(t("মুক্ত হয়েছে","Released"),side.released,l,labels);if(side.otherCount>0)ProfileFact(t("অন্যান্য অবস্থার রেকর্ড","Other status records"),l.digits(side.otherCount.toString()))}};Text(t("এসক্রো ওয়ালেটের টাকা নয়। ক্রেতা ও সরবরাহকারীর হিসাব আলাদা।","Escrow is separate from your wallet. Buyer and supplier perspectives are not added together."))}
     panel=="changes"->{Text(t("ব্যালান্সের পরিবর্তন","Balance movements"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("wallet-movements"));ProfileCard{WalletMeasure(t("নথিভুক্ত ক্রেডিট","Posted credits"),v.ledger.credits,l,labels);WalletMeasure(t("নথিভুক্ত ডেবিট","Posted debits"),v.ledger.debits,l,labels);ProfileFact(t("নথিভুক্ত রিফান্ড ক্রেডিট","Posted refund credits"),money(v.totalRefunds))};Text(t("এগুলি পোস্ট হওয়া ওয়ালেট রেকর্ড; ব্যাংকের প্রাপ্তি বা অপেক্ষমাণ প্রদানকারীর অর্থ নয়।","These are posted wallet entries, not bank receipts or pending provider funds."));WalletRecent(v,l,labels,open={go("transaction-detail","id="+Uri.encode(it))},archive={go("transaction-history")})}
     breakdown->{Text(t("ব্যালান্সের বিভাজন","Balance breakdown"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("wallet-breakdown"));ProfileCard{ProfileFact(t("উপলভ্য","Available"),money(v.availableBalance));ProfileFact(t("অপেক্ষমাণ উত্তোলন হোল্ড","Pending withdrawal holds"),money(v.reservedForWithdrawal));ProfileFact(t("নথিভুক্ত রিফান্ড ক্রেডিট","Posted refund credits"),money(v.totalRefunds));ProfileFact(t("নথিভুক্ত ওয়ালেট ব্যালান্স","Recorded wallet balance"),money(v.recordedBalance,v.currency))}
      AccountRow(t("ব্যালান্সের ধরন","Balance types"),t("হোল্ড, এসক্রো ও উপলভ্য","Holds, escrow and availability"),"Wallet","wallet-open-types"){panel="types"};AccountRow(t("ব্যালান্সের পরিবর্তন","Balance movements"),t("নথিভুক্ত লেনদেন","Posted transactions"),"ReceiptLong","wallet-open-changes"){panel="changes"}}
     else->{Text(t("আপনার ব্যালান্স ও লেনদেন","Your balance and transactions"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("wallet-root"));Surface(color=MaterialTheme.colorScheme.primary,contentColor=MaterialTheme.colorScheme.onPrimary,shape=RoundedCornerShape(16.dp),modifier=Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){Text(amountLabel);Text(money(v.availableBalance),fontSize=30.sp,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("wallet-available"));Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){Button(onClick={go("add-money")},enabled=canReport,colors=ButtonDefaults.filledTonalButtonColors(),modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text(t("টাকা যোগ","Add money"))};Button(onClick={go("withdraw-money")},enabled=canMove,colors=ButtonDefaults.filledTonalButtonColors(),modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text(t("টাকা তুলুন","Withdraw"))}}}}
      AccountRow(t("লেনদেন","Transactions"),null,"ReceiptLong","wallet-transactions"){go("transaction-history")};AccountRow(t("ব্যাংক অ্যাকাউন্ট","Bank accounts"),null,"AccountBalance","wallet-bank"){go("bank-accounts")};AccountRow(t("কার্ড","Cards"),null,"CreditCard","wallet-cards"){go("credit-debit-cards")};WalletRecent(v,l,labels,open={go("transaction-detail","id="+Uri.encode(it))},archive={go("transaction-history")})}
    }
   }
  }
 }
}
@Composable private fun WalletAction(label:String,tag:String,enabled:Boolean,fn:()->Unit){OutlinedButton(onClick=fn,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag)){Text(label)}}
@Composable private fun WalletMeasure(name:String,v:PostedMeasure?,l:ZylodLanguage,labels:StatementLabels){val t=l::choose
 ProfileFact(name,if(v==null)t("নথিভুক্ত নেই","Not recorded")else if(v.total!=null)labels.ledgerMoney(v.total,v.currency)else t("পরিচিত অংশ: ","Known portion: ")+labels.ledgerMoney(v.knownAmount,v.currency)+t(" · অনির্ধারিত রেকর্ড: "," · unresolved entries: ")+l.digits(v.unknownCount.toString()))}
@Composable private fun WalletRecent(v:OwnerWallet,l:ZylodLanguage,labels:StatementLabels,open:(String)->Unit,archive:()->Unit){val t=l::choose
 Text(t("সাম্প্রতিক লেনদেন","Recent transactions"),fontWeight=FontWeight.Bold);if(v.recentTransactions.isEmpty())Text(t("কোনো পোস্ট হওয়া লেনদেন নেই।","No posted wallet entries."));for((i,row) in v.recentTransactions.withIndex()){
  val amt=if(row.currency==null||walletMinor(row.amount)==null)t("মুদ্রা বা অঙ্ক যাচাই করা যায়নি","Amount or currency not verified")else labels.ledgerMoney(row.amount,row.currency,signed=true)
  AccountRow(labels.entryType(row.type),amt+" · "+(labels.orderDate(row.date)?:t("তারিখ নথিভুক্ত নেই","Date not recorded")),"ReceiptLong","wallet-recent-"+i){open(row.id)}}
 AccountRow(t("সব লেনদেন দেখুন","View all transactions"),null,"list","wallet-all"){archive()}}
