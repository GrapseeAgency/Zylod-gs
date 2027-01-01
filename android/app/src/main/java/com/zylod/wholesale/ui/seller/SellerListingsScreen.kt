package com.zylod.wholesale.ui.seller

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.theme.*
import com.zylod.wholesale.ui.wishlist.decimals

internal fun phaseName(v:String,l:ZylodLanguage)=when(v){
 "all"->l.choose("সব পণ্য","All listings");"public"->l.choose("প্রকাশের চিহ্ন সক্রিয়","Catalog flags allow public listing");"hidden"->l.choose("বিক্রেতার বন্ধ পণ্য","Seller-hidden")
 "approved"->l.choose("অনুমোদিত","Approved");"submitted"->l.choose("পর্যালোচনায় জমা","Submitted for review");"rejected"->l.choose("বাতিলের সিদ্ধান্ত","Recorded rejection");"withdrawn"->l.choose("অনুমোদন প্রত্যাহার","Approval withdrawn")
 "decision_unclassified"->l.choose("সিদ্ধান্তের ধরন নির্দিষ্ট নয়","Decision not classified");"conflicting"->l.choose("পরস্পরবিরোধী রেকর্ড","Conflicting records");else->l.choose("পর্যালোচনার সিদ্ধান্ত নেই","No recorded moderation decision")
}
@Composable private fun ListingTerms(r:ManagedRow,l:ZylodLanguage,all:Boolean=false){
 val t=l::choose
 Text(r.name,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold);r.sku?.let{Text("SKU: "+it,style=MaterialTheme.typography.bodySmall)}
 Text(if(r.hasBDTBasis())t("ঘোষিত মূল মূল্য: ৳","Declared base: ৳")+decimals(r.declaredBasePrice,l) else t("বাংলাদেশি টাকায় নির্ভরযোগ্য মূল্য নেই","No reliable BDT base price"))
 val pack=r.bundleSize;Text(t("ক্রয়ের একক: ","Purchase unit: ")+r.unit+(if(pack!=null&&pack>1)t(" · প্রতি প্যাকে "," · Pack of ")+decimals(pack,l)else "")+t(" · ন্যূনতম "," · MOQ ")+decimals(r.moq,l))
 Text(t("ঘোষিত মজুত: ","Declared stock: ")+decimals(r.declaredStock,l));Text(phaseName(r.moderation,l),color=MaterialTheme.colorScheme.primary)
 if(all){Line(t("বিক্রেতার দৃশ্যমানতা","Seller visibility"),if(r.isActive)t("চালু","Active")else t("বন্ধ","Hidden"))
    r.lastDecisionAt?.let{Line(t("কর্মীর সর্বশেষ সিদ্ধান্তের সময়","Latest staff decision"),l.digits(it))};r.latestStaffReason?.let{Line(t("নথিভুক্ত কারণ","Recorded reason"),it)}
    Text(t("মূল্যটি পণ্যের ঘোষিত ভিত্তিমূল্য। নির্বাচিত বিকল্প, স্তর ও প্যাকের শর্ত আলাদা হতে পারে।","This is the declared listing base. Selected option, tier and pack terms may differ."),style=MaterialTheme.typography.bodySmall)}
}
@Composable internal fun SellerListingsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val u=remember(query){Uri.parse("https://list.invalid/?"+query.removePrefix("?"))}
 val ids=listOfNotNull(u.getQueryParameter("id"),u.getQueryParameter("productId")).distinct()
 val valid=u.queryParameterNames.all{it in setOf("id","productId","state","q")&&u.getQueryParameters(it).size==1}&&ids.size<=1;val id=if(valid)ids.firstOrNull()else ""
 val filter=u.getQueryParameter("state")?:"all";val term=u.getQueryParameter("q").orEmpty()
 val vm:SellerListingsViewModel=viewModel(key="seller-listings-register"){SellerListingsViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 var selected by remember{mutableStateOf(filter)};var search by remember(query){mutableStateOf(term)}
 DisposableEffect(query){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    fun start(){vm.enter(id,filter,term)};val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")start()}
    auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);start();onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 val row=s.selected;val prev=s.preview;val orig=s.original;val k=s.key;val mode=s.mode
 fun back(){when{!s.busy&&k==null&&mode=="confirm"->vm.cancel();!s.busy&&k==null&&mode!="list"->vm.backToList();else->onBack?.invoke()}}
 BackHandler(onBack!=null){back()}
 val action=when{k!=null->if(orig!=null||s.absent)t("বর্তমান অবস্থা দেখুন","Read current status")else t("মূল রসিদ পড়ুন","Read original")
    s.store==null->if(s.error=="login")t("প্রবেশ করুন","Sign in")else t("আবার পড়ুন","Try again")
    mode=="filters"->t("ফিল্টার প্রয়োগ করুন","Apply filter");mode=="confirm"->if(prev?.targetActive==true)t("নিশ্চিত করে চালু করুন","Confirm show listing")else t("নিশ্চিত করে বন্ধ করুন","Confirm hide listing")
    mode=="actions"&&row!=null->t("পণ্য সম্পাদনা","Edit listing");else->t("নতুন পণ্য যোগ করুন","Add a product")}
 fun act(){when{k!=null->if(orig!=null||s.absent)vm.finish()else vm.recover();s.store==null->if(s.error=="login")openPage("login","")else vm.enter(id,filter,term)
    mode=="filters"->vm.apply(selected,search);mode=="confirm"->vm.confirm();mode=="actions"&&row!=null->openPage("edit-product","productId="+Uri.encode(row.id));else->openPage("add-product","")}}
 key(mode,s.from,id,k?.key){AuthReferenceFrame(t("পণ্য তালিকা ব্যবস্থাপনা","Manage product listings"),::back,action,::act,busy=s.busy){
  if(s.error!=null){val err=when(s.error){"login"->t("নিজের বিক্রেতা হিসাবে প্রবেশ করুন।","Sign in with your supplier account.");"denied"->t("অনুমোদিত বিক্রেতার প্রোফাইল প্রয়োজন।","An approved supplier profile is required.");"missing","scope"->t("নিজের দোকানে এই রেকর্ড পাওয়া যায়নি।","No matching record in your store.");"changed"->t("পর্যালোচনার পর রেকর্ড বদলেছে। বর্তমান তথ্য আগে পড়ুন।","The record changed. Refresh the current terms before reviewing again.");"original"->t("মূল রসিদ নিশ্চিত হয়নি। আবার পড়লে কোনো পরিবর্তন হবে না।","Original not confirmed. Reading again cannot change visibility.");else->t("বর্তমান তথ্য নিশ্চিত করা যায়নি।","Current records could not be confirmed.")}
     Text(err,Modifier.testTag("listings-problem-"+s.error),color=MaterialTheme.colorScheme.error);if(s.error=="changed"&&row!=null&&k==null)Link(t("পণ্য আবার পড়ুন","Read listing again"),"listings-reload"){vm.select(row.id)}}
  when{
    k!=null->{if(orig!=null){Text(t("দৃশ্যমানতা পরিবর্তনের মূল রসিদ","Original visibility receipt"),Modifier.testTag("listings-original-matched"),style=MaterialTheme.typography.titleLarge);Line(t("পণ্য","Listing"),orig.productName);Line(t("এই জমার সময়","Recorded at"),l.digits(orig.recordedAt))
        Line(t("তখনকার ফল","Outcome at filing"),if(orig.recordedActive)t("বিক্রেতার দৃশ্যমানতা চালু","Seller visibility enabled")else t("বিক্রেতার দৃশ্যমানতা বন্ধ","Seller visibility disabled"));Text(t("অর্ডার বাতিল বা স্টক পরিবর্তন হয়নি।","No order was cancelled and stock did not change."))}
       else if(s.absent)Text(t("কোনো মূল রসিদ পাওয়া যায়নি।","No original receipt was found."),Modifier.testTag("listings-original-absent"))}
    s.store==null->Unit
    mode=="filters"->{Text(t("পণ্যের অবস্থা ফিল্টার","Filter listing status"),Modifier.testTag("listings-filters"),style=MaterialTheme.typography.titleLarge)
      listingStates.forEach{v->val checked=selected==v
        Surface(modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("listings-filter-"+v).selectable(selected=checked,role=Role.RadioButton,onClick={selected=v}),shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,if(checked)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
          Row(Modifier.padding(10.dp),verticalAlignment=Alignment.CenterVertically){RadioButton(checked,null);Spacer(Modifier.width(8.dp));Text(phaseName(v,l))}}}}
    mode=="confirm"&&prev!=null->{Text(if(prev.targetActive)t("পণ্য চালু করার নিশ্চিতকরণ","Confirm show listing")else t("পণ্য বন্ধ করার নিশ্চিতকরণ","Confirm hide listing"),Modifier.testTag("listings-visibility-review"),style=MaterialTheme.typography.titleLarge)
       ListingTerms(prev.current,l);Line(t("আগের অর্ডার লাইন","Historical order lines"),l.digits(prev.historicalOrderLines.toString()))
       Text(if(prev.catalogFlagsAllowPublicAfter)t("চালু করলে বর্তমান অনুমোদন চিহ্ন প্রকাশের সুযোগ দেয়।","Current approval flags allow public listing after this change.")else t("পরিবর্তনের পরে প্রকাশের সব চিহ্ন সক্রিয় থাকবে না।","The listing will not have all public eligibility flags after this change."))
       Text(t("এটি পণ্য মোছা নয়। আগের অর্ডার, মজুত বা বাজারের অনুমোদন বদলাবে না।","This does not delete the listing, cancel historical orders, alter stock or grant marketplace approval."))
       Link(t("পরিবর্তন না করে ফিরুন","Cancel without changing"),"listings-visibility-cancel",vm::cancel)}
    mode=="actions"&&row!=null->{Text(t("পণ্য তালিকার কার্যক্রম","Listing actions"),Modifier.testTag("listings-actions"),style=MaterialTheme.typography.titleLarge);ListingTerms(row,l,true)
       Link(if(row.isActive)t("পণ্য বন্ধ করার আগে দেখুন","Review hiding this listing")else t("পণ্য চালু করার আগে দেখুন","Review showing this listing"),"listings-visibility",vm::review)}
    mode=="list"->{Text(s.store!!.companyName,Modifier.testTag("listings-register"),style=MaterialTheme.typography.titleLarge)
       OutlinedTextField(search,{search=it},label={Text(t("পণ্যের নাম বা SKU","Listing name or SKU"))},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("listings-query"))
       Link(t("দোকানের সব পণ্যে খুঁজুন","Search the full store register"),"listings-search"){vm.apply(s.filter,search)}
       Link(t("অবস্থা: ","Status: ")+phaseName(s.filter,l),"listings-filters-open"){selected=s.filter;vm.showFilter()}
       val total=s.total;if(total!=null)Line(t("মিলে যাওয়া পণ্য","Matching listings"),l.digits(total.toString()),"listings-count")
       s.rows.drop(s.from).take(20).forEach{r->OutlinedCard(Modifier.fillMaxWidth().testTag("listings-row-"+r.id)){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){ListingTerms(r,l);Link(t("পণ্যের কার্যক্রম","Listing actions"),"listings-select-"+r.id){vm.select(r.id)}}}}
       if(total==0)Text(t("নির্বাচিত শর্তে পণ্য নেই।","No listing matches the selected filters."),Modifier.testTag("listings-empty"))
       if(s.from>0)Link(t("আগের পৃষ্ঠা","Previous page"),"listings-previous",vm::previousPage)
       if(s.next!=null||s.from+20<s.rows.size)Link(t("পরের পৃষ্ঠা","Next page"),"listings-next",vm::nextPage)}
  }
 }}
}
