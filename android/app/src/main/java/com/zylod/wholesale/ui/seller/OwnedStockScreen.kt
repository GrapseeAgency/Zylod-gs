package com.zylod.wholesale.ui.seller

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.theme.*
import com.zylod.wholesale.ui.wishlist.decimals

private fun stockLabel(k:String,l:ZylodLanguage)=when(k){
 "all"->l.choose("সব SKU","All SKUs");"public"->l.choose("প্রকাশিত তালিকা","Published flags");"unpublished"->l.choose("অপ্রকাশিত তালিকা","Unpublished flags");"low"->l.choose("কম স্টক","Low stock");"out"->l.choose("স্টক নেই","Out of stock");"in_stock"->l.choose("স্টক আছে","In stock");else->l.choose("যাচাই করা যায়নি","Not confirmed")
}
private fun amount(q:Double?,l:ZylodLanguage)=q?.let{decimals(it,l)}?:l.choose("নথিভুক্ত নেই","Not recorded")
@Composable private fun SkuSummary(row:StockSku,l:ZylodLanguage){
 val t=l::choose
 Text(row.productName,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleMedium)
 if(row.variantId!=null)Text(listOfNotNull(row.variantName,row.variantValue,row.variantSku).joinToString(" · "))else row.productSku?.let{Text("SKU: "+it)}
 Text(t("ক্যাটালগে বিক্রয়যোগ্য: ","Available in catalog: ")+amount(row.catalogQuantity,l)+" "+row.unit+(row.bundleSize?.takeIf{it>1}?.let{t(" · প্রতি প্যাকে "," · Pack of ")+amount(it,l)}?:""))
 Text(stockLabel(row.alert,l),color=MaterialTheme.colorScheme.primary)
}
@Composable internal fun OwnedStockScreen(onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val u=remember(query){Uri.parse(sellerRouteUri(query))};val pid=u.getQueryParameter("productId");val vid=u.getQueryParameter("variantId")
 val good=u.queryParameterNames.all{it in setOf("productId","variantId","view","state","q")&&u.getQueryParameters(it).size==1}&&(pid!=null||vid==null)
 val target=if(!good)StockTarget("",null)else pid?.let{StockTarget(it,vid)};val initial=u.getQueryParameter("view")?:if(pid==null)"register"else "detail";val f=u.getQueryParameter("state")?:"all";val initialQ=u.getQueryParameter("q").orEmpty()
 val vm:OwnedStockViewModel=viewModel(key="owned-stock-register"){OwnedStockViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 var search by remember(query){mutableStateOf(initialQ)};val det=s.detail;val row=det?.row;val key=s.frozen;val p=s.review;val original=s.original
 var quantity by remember(s.owner,row?.id()){mutableStateOf("")};var reason by remember(s.owner,row?.id()){mutableStateOf("")}
 DisposableEffect(query){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    fun start(){vm.enter(target,initial,f,initialQ)};val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){quantity="";reason="";start()}}
    auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);start();onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 fun back(){if(key!=null||s.busy||s.shop==null||s.stage=="register")onBack?.invoke()else if(s.stage=="low")vm.filter("all",s.query)else vm.back()}
 BackHandler(onBack!=null){back()}
 val action=when{key!=null->if(original!=null||s.absent)t("বর্তমান স্টকে ফিরুন","Return to current stock")else t("মূল রসিদ পড়ুন","Read original");s.shop==null->if(s.issue=="login")t("প্রবেশ করুন","Sign in")else t("আবার পড়ুন","Read again")
   s.stage=="review"->t("নিশ্চিত করে ক্যাটালগ স্টক বাড়ান","Confirm catalog restock");s.stage=="restock"->t("পরিবর্তন পর্যালোচনা","Review restock")
   s.stage=="detail"&&row!=null->t("স্টক পুনঃভর্তি","Restock");s.stage=="register"->t("কম স্টক দেখুন","Show low stock");else->t("ফিরে যান","Go back")}
 fun primary(){when{key!=null->if(original!=null||s.absent){quantity="";reason="";vm.finish()}else vm.recover();s.shop==null->if(s.issue=="login")open("login","")else vm.enter(target,initial,f,initialQ)
   s.stage=="review"->vm.confirm();s.stage=="restock"->vm.preview(quantity,reason);s.stage=="detail"&&row!=null->vm.select(row.id(),"restock");s.stage=="register"->vm.filter("low",search);else->back()}}
 key(s.stage,s.from,s.historyFrom,target,key?.key){AuthReferenceFrame(t("ইনভেন্টরি ব্যবস্থাপনা","Inventory management"),::back,action,::primary,busy=s.busy,
 enabled=!(s.stage in setOf("restock","detail")&&row!=null&&row.catalogQuantity==null)){
    if(s.issue!=null){Text(when(s.issue){"login"->t("নিজের বিক্রেতা হিসাবে প্রবেশ করুন।","Sign in as the owning supplier.");"denied"->t("অনুমোদিত বিক্রেতা প্রয়োজন।","An approved supplier profile is required.");"scope","missing"->t("নির্দিষ্ট পণ্য বা বিকল্পটি নিজের দোকানে নেই।","Exact product or option not found in this store.")
        "changed"->t("এই SKU-এর অবস্থা বদলেছে বা হিসাব মেলেনি। বর্তমান তথ্য আবার পড়ুন।","This SKU changed or the stock basis does not reconcile. Read it again.");"terms"->t("সঠিক ধনাত্মক পরিমাণ (সর্বোচ্চ দুই দশমিক) ও ৩–৩০০ অক্ষরের কারণ দিন।","Enter a positive quantity with up to two decimal places and a reason of 3–300 characters.");"original"->t("মূল রসিদ নিশ্চিত নয়; আবার পড়লে স্টক বাড়বে না।","Original not confirmed. Reading it again cannot add stock.");else->t("রেকর্ড নিশ্চিত করা যায়নি।","Could not verify the records.")},Modifier.testTag("stock-problem-"+s.issue),color=MaterialTheme.colorScheme.error)
        if(s.issue=="changed"&&row!=null&&key==null)Link(t("SKU আবার পড়ুন","Reload exact SKU"),"stock-reload"){vm.select(row.id())}}
    when{
      key!=null->{if(original!=null){Text(t("পুনঃভর্তির মূল রসিদ","Original restock receipt"),Modifier.testTag("stock-original-matched"),style=MaterialTheme.typography.titleLarge);Line(t("পণ্য","Product"),original.productName);Line(t("নির্দিষ্ট SKU","Exact SKU"),listOfNotNull(original.variantSku?:original.productSku,original.variantValue).joinToString(" · "))
           Line(t("SKU: আগে → পরে","SKU: before → after"),amount(original.before,l)+" → "+amount(original.after,l));Line(t("পণ্যের মোট","Product total"),amount(original.productBefore,l)+" → "+amount(original.productAfter,l))
           Line(t("নথিভুক্ত কারণ","Recorded reason"),original.reason);Line(t("রেকর্ডের সময়","Recorded at"),l.digits(original.recordedAt));Text(t("গুদামের গণনা বা সংরক্ষণ করা হয়নি।","No warehouse count or reservation was filed."))}
        else if(s.absent)Text(t("এই চাবির মূল জমা মেলেনি।","No original found under this key."),Modifier.testTag("stock-original-absent"))}
      s.shop==null->Unit
      s.stage=="register"||s.stage=="low"->{Text(if(s.stage=="low")t("কম স্টকের সতর্কতা","Stock alerts")else t("পণ্য ও বিকল্পের স্টক","Product and option stock"),Modifier.testTag("stock-"+s.stage),style=MaterialTheme.typography.titleLarge)
         OutlinedTextField(search,{search=it},label={Text(t("নাম বা নির্দিষ্ট SKU","Name or exact SKU"))},modifier=Modifier.fillMaxWidth().testTag("stock-query"),singleLine=true)
         Link(t("পুরো তালিকায় খুঁজুন","Search full register"),"stock-search"){vm.filter(s.filter,search)}
         Selector(stockLabel(s.filter,l),"stock-filter",stockFilters.map{it to stockLabel(it,l)}){v,_->vm.filter(v,search)}
         s.total?.let{Line(t("মিলে যাওয়া SKU","Matching SKUs"),l.digits(it.toString()),"stock-total")}
         s.rows.drop(s.from).take(20).forEach{r->OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){SkuSummary(r,l);Link(t("SKU বিস্তারিত","SKU details"),"stock-item-"+r.productId+"-"+(r.variantId?:"base")){vm.select(r.id())}}}}
         if(s.total==0)Text(t("মিলে যাওয়া পণ্য নেই।","No matching SKUs."),Modifier.testTag("stock-empty"))
         if(s.from>0)Link(t("আগের পৃষ্ঠা","Previous page"),"stock-prev"){vm.turn(false)};if(s.next!=null||s.from+20<s.rows.size)Link(t("পরের পৃষ্ঠা","Next page"),"stock-next"){vm.turn(true)}}
      det!=null&&row!=null->{when(s.stage){
        "detail"->{Text(t("SKU-র বর্তমান অবস্থা","Current SKU record"),Modifier.testTag("stock-detail"),style=MaterialTheme.typography.titleLarge);SkuSummary(row,l)
          Line(t("পণ্যের মোট স্টক","Whole listing stock"),amount(row.productTotal,l));Line(t("সতর্কতার সীমা","Alert threshold"),amount(row.threshold,l)+" · "+if(row.thresholdSource=="seller_setting")t("বিক্রেতার নির্ধারিত সীমা","Seller setting")else t("বাজারের সাধারণ সীমা","Marketplace default"))
          Line(t("সংরক্ষিত / গুদামে হাতে","Reserved / physical on hand"),t("নির্দিষ্ট রেকর্ড নেই","Not recorded"))
          Link(t("গুদামভিত্তিক স্টক","Warehouse allocations"),"stock-warehouses"){vm.select(row.id(),"warehouse")};Link(t("স্টক পরিবর্তনের লগ","Stock change log"),"stock-history"){vm.select(row.id(),"history")}}
        "restock"->{Text(t("স্টক পুনঃভর্তি","Restock SKU"),Modifier.testTag("stock-restock"),style=MaterialTheme.typography.titleLarge);SkuSummary(row,l);Input(t("যোগ করার পরিমাণ","Quantity to add"),quantity,"restock-qty",{quantity=it},true)
          OutlinedTextField(reason,{reason=it},label={Text(t("পরিবর্তনের কারণ","Reason for change"))},modifier=Modifier.fillMaxWidth().testTag("stock-reason"),minLines=2);Text(t("শুধু এই SKU-এর বিক্রয়যোগ্য স্টক বাড়বে।","Only this SKU’s sellable catalog stock will increase."))}
        "review"->{if(p!=null){Text(t("পুনঃভর্তির আগে মিলিয়ে নিন","Review before restocking"),Modifier.testTag("stock-review"),style=MaterialTheme.typography.titleLarge);SkuSummary(p.row,l)
           Line(t("SKU","SKU"),amount(p.before,l)+" → "+amount(p.after,l));Line(t("পণ্যের মোট","Product total"),amount(p.productBefore,l)+" → "+amount(p.productAfter,l));Line(t("কারণ","Reason"),p.reason)
           Text(t("কোনো অর্ডার বা গুদামের বরাদ্দ তৈরি হবে না।","No order or warehouse allocation will be created."));Link(t("স্টক না বদলে ফিরুন","Cancel without changing stock"),"stock-review-cancel",vm::back)}}
        "warehouse"->{val w=det.warehouse;Text(t("গুদামভিত্তিক স্টক","Warehouse stock"),Modifier.testTag("stock-allocation-"+w.status),style=MaterialTheme.typography.titleLarge)
          Text(when(w.status){"current"->t("বর্তমান গণনা SKU ও গুদামের সঙ্গে মিলেছে।","Current counts reconcile with this SKU and its warehouses.");"needs_reconciliation"->t("আগের গণনা আর বর্তমান নয়। পুনরায় মিলিয়ে দেখা দরকার।","Previous declarations are stale and need reconciliation.");"aggregate_mismatch"->t("পণ্যের মোট ও বিকল্পের মজুত মিলেনি।","Parent and option totals do not agree.");else->t("এই SKU-এর কোনো গুদাম বরাদ্দ নথিভুক্ত নেই।","No warehouse allocation is recorded for this SKU.")})
          w.locations.forEach{x->Text(x.name,style=MaterialTheme.typography.titleMedium);Line(t("বর্তমান বরাদ্দ","Current allocation"),amount(x.currentQuantity,l));Line(t("শেষ নথিভুক্ত","Last declared"),amount(x.lastRecordedQuantity,l))}
          Line(t("বর্তমানে বরাদ্দহীন","Currently unallocated"),amount(w.currentUnallocatedQuantity,l));w.lastReconciledAt?.let{Line(t("শেষ মিলিয়ে দেখা","Last reconciliation"),l.digits(it))}}
        "history"->{Text(t("স্টক পরিবর্তনের লগ","Stock change log"),Modifier.testTag("stock-event-log"),style=MaterialTheme.typography.titleLarge);Line(t("সংরক্ষিত পরিবর্তন","Retained adjustments"),s.historyTotal?.let{l.digits(it.toString())}?:t("অনিশ্চিত","Unconfirmed"))
          if(s.historyTotal==0)Text(t("নথিভুক্ত পরিবর্তন নেই।","No retained adjustments."));s.events.drop(s.historyFrom).take(20).forEach{e->OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(10.dp)){Text(e.at?.let(l::digits)?:t("সময় নথিভুক্ত নেই","Time not recorded"));Text(amount(e.before,l)+" → "+amount(e.after,l));Text(e.reason?:t("কারণ নথিভুক্ত নেই","No recorded reason"))}}}
          if(s.historyFrom>0)Link(t("আগের পরিবর্তন","Previous changes"),"stock-log-prev"){vm.historyTurn(false)};if(s.historyNext!=null||s.historyFrom+20<s.events.size)Link(t("আরও পরিবর্তন","More changes"),"stock-log-next"){vm.historyTurn(true)}}
      }}
    }
 }}
}
