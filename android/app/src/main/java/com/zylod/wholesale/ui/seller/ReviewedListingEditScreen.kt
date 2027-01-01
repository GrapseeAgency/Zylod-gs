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
import com.zylod.wholesale.ui.suppliercore.*
import com.zylod.wholesale.ui.theme.*

@Composable internal fun ReviewedListingEditScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val u=remember(query){Uri.parse(sellerRouteUri(query))};val ids=listOfNotNull(u.getQueryParameter("id"),u.getQueryParameter("productId")).distinct()
 val ok=u.queryParameterNames.all{it in setOf("id","productId","view")&&u.getQueryParameters(it).size==1}&&ids.size<=1
 val id=if(ok)ids.firstOrNull()else "";val initial=u.getQueryParameter("view")?:"main"
 val vm:ReviewedListingEditViewModel=viewModel(key="exact-supplier-product-editor"){ReviewedListingEditViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(id,initial){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    fun start(){vm.enter(id,initial)};val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")start()}
    auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);start();onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 val stage=s.step;val current=s.current;val d=s.terms;val k=s.key;val p=s.preview;val orig=s.original
 fun back(){if(k==null&&!s.busy&&!s.outdatedLocal&&stage!="main"&&current!=null)vm.step("main")else onBack?.invoke()}
 BackHandler(onBack!=null){back()}
 val primary=when{k!=null->if(orig!=null||s.absent)t("বর্তমান পণ্যে ফিরুন","Return to current listing")else t("মূল রসিদ পড়ুন","Read original")
   s.outdatedLocal->t("পুরোনো খসড়া বাদ দিয়ে বর্তমান পণ্য পড়ুন","Discard stale draft and use current listing")
   current==null->when(s.issue){"select"->t("নিজের পণ্য বাছুন","Choose an owned listing");"login"->t("প্রবেশ করুন","Sign in");else->t("আবার পড়ুন","Read again")}
   stage=="impact"->t("পরিবর্তন নিশ্চিত করে সংরক্ষণ","Confirm and save changes")
   stage=="basic"->t("মূল্য ও ভ্যারিয়েন্টে যান","Review price and options");else->t("পরিবর্তনের প্রভাব দেখুন","Review change impact")}
 fun act(){when{k!=null->if(orig!=null||s.absent)vm.finish()else vm.recover();s.outdatedLocal->vm.discardStale()
    current==null->when(s.issue){"select"->openPage("product-listings-manager","");"login"->openPage("login","");else->vm.enter(id,initial)}
    stage=="impact"->vm.confirm();stage=="basic"->vm.step("terms");else->vm.review()}}
 key(stage,id,k?.key){AuthReferenceFrame(t("পণ্য সম্পাদনা","Edit product"),::back,primary,::act,busy=s.busy){
    if(s.issue!=null){val word=when(s.issue){
      "select"->t("সম্পাদনার জন্য নিজের তালিকা থেকে নির্দিষ্ট পণ্য বাছুন।","Choose a specific product from your own listings.")
      "login"->t("বিক্রেতা হিসাবে প্রবেশ করুন।","Sign in as the owning supplier.")
      "denied"->t("এই হিসাবের অনুমোদিত দোকানে সম্পাদনার অধিকার নেই।","This account is not allowed to edit this store.")
      "missing","scope"->t("নিজের দোকানে এই নির্দিষ্ট পণ্যটি পাওয়া যায়নি।","This exact listing was not found in your shop.")
      "basis"->t("বর্তমান মুদ্রা বা পণ্যের তথ্য নিরাপদে সম্পাদনযোগ্য নয়।","The recorded currency or product terms cannot be edited safely.")
      "original"->t("মূল রসিদ এখনও নিশ্চিত নয়। আবার পড়লে পরিবর্তন জমা হয় না।","Original not yet confirmed. Reading it again cannot submit another edit.")
      "conflict"->t("অন্য পরিবর্তন আগে হয়েছে। নতুন তথ্য পড়ে আবার পর্যালোচনা করুন।","The listing changed. Read it again and review the new terms.")
      "terms"->t("মূল্য, পরিমাণ, বিকল্প, স্তর ও বৈশিষ্ট্যের তথ্য পুনরায় দেখুন।","Check the price, quantities, options, tiers and specification fields.")
      "unchanged"->t("বর্তমান পণ্য থেকে কিছু বদলানো হয়নি।","Nothing has changed from the current listing.")
      "storage"->t("এই যন্ত্রে খসড়া বা রসিদ সংরক্ষণ করা যায়নি।","The device could not safely save the draft or receipt.")
      else->t("বর্তমান রেকর্ড নিশ্চিত করা যায়নি।","Could not confirm the current record.")
    };Text(word,Modifier.testTag("edit-problem-"+s.issue),color=MaterialTheme.colorScheme.error)
    if(s.issue=="conflict"&&k==null)Link(t("পরিবর্তিত পণ্য পড়ুন","Reload changed listing"),"edit-refresh"){vm.enter(id)}}
    when{
     k!=null->{if(orig!=null){Text(t("পরিবর্তনের মূল রসিদ","Original edit receipt"),Modifier.testTag("edit-original-matched"),style=MaterialTheme.typography.titleLarge);Line(t("রেকর্ডের সময়","Recorded at"),l.digits(orig.recordedAt));Text(t("আগের অর্ডারের তথ্য বদলায়নি।","Earlier order lines have not been changed."));ReadTerms(orig.product,l)}
         else if(s.absent)Text(t("এই চাবির কোনো জমা মেলেনি।","No original filing found under this key."),Modifier.testTag("edit-original-absent"))}
     current==null||d==null->Unit
     s.outdatedLocal->{Text(t("পণ্যের সংস্করণ বদলেছে। আগের খসড়া নতুন তথ্যের ওপর বসানো হয়নি।","Product revision changed. The older local draft has not been applied over it."),Modifier.testTag("edit-stale-draft"))}
     stage=="impact"&&p!=null->{Text(t("পরিবর্তনের প্রভাব","Impact of changes"),Modifier.testTag("edit-impact"),style=MaterialTheme.typography.titleLarge)
        Line(t("দোকান","Store"),current.supplier.companyName);Line(t("পণ্য","Product"),p.productId)
        for((title,key) in listOf(t("পণ্যের নাম","Name") to "name",t("ক্রয়ের একক","Purchase unit") to "unit",t("প্যাক সাইজ","Pack size") to "bundleSize",t("সর্বনিম্ন ক্রয়","Minimum order") to "moq",t("সাধারণ মূল্য","Base price") to "basePrice",t("মজুত","Stock") to "stockQuantity")){
          val old=current.product.word(key);val new=p.proposed.word(key);if(old!=new)Line(title,(old?.let(l::digits)?:t("নেই","None"))+" → "+(new?.let(l::digits)?:t("নেই","None")))
        }
        Line(t("বিভাগ","Category"),p.categoryPath.joinToString(" › "){it.name})
        for((title,ids2) in listOf(t("বাদ পড়া বিকল্প","Removed options") to p.removedVariantIds,t("বাদ পড়া মূল্যস্তর","Removed tiers") to p.removedTierIds,t("বাদ পড়া বৈশিষ্ট্য","Removed specifications") to p.specificationChanges.removedIds))if(ids2.isNotEmpty())Line(title,ids2.joinToString(" · "))
        Text(t("নতুন অর্ডারে পর্যালোচিত শর্ত প্রযোজ্য। আগের অর্ডারে পরিবর্তন হবে না।","These reviewed terms apply to future purchases. Historical orders stay unchanged."))
        ReadTerms(p.proposed,l);Link(t("সংরক্ষণ না করে ফিরুন","Return without saving"),"edit-cancel-preview"){vm.step("main")}}
     else->{val f=d.form;fun put(form:SupplierFormsFormFields)=vm.update(d.copy(form=form))
        Text(when(stage){"basic"->t("মৌলিক তথ্য সম্পাদনা","Edit basic information");"terms"->t("মূল্য ও ভ্যারিয়েন্ট পরিবর্তন","Change price and options");else->t("বর্তমান পণ্যের তথ্য","Current listing")},Modifier.testTag("edit-"+stage),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        if(stage=="main"){Line(t("দোকান","Store"),current.supplier.companyName);Line(t("পণ্য","Product"),f.name)
            Line(t("পণ্য কোড","Listing SKU"),f.sku.ifBlank{t("নথিভুক্ত নেই","Not recorded")})
            Line(t("ক্যাটাগরি","Category"),f.categoryLabel);Line(t("প্রতি এককের মূল্য","Base price"),"৳"+l.digits(f.basePrice))
            Link(t("মৌলিক তথ্য পরিবর্তন","Edit basics"),"edit-basic-open"){vm.step("basic")};Link(t("মূল্য, বিকল্প ও বৈশিষ্ট্য","Edit price, options and specifications"),"edit-terms-open"){vm.step("terms")}}
        if(stage=="basic"){Input(t("পণ্যের নাম","Product name"),f.name,"edit-name",{put(f.copy(name=it))})
          if(s.categories.isNotEmpty())Selector(f.categoryLabel.ifBlank{t("বিভাগ","Category")},"edit-category",s.categories){i,n->put(f.copy(categoryId=i,categoryLabel=n))}
          else Line(t("বিভাগ (নতুন তালিকা পাওয়া যায়নি)","Category (replacement choices unavailable)"),f.categoryLabel)
          Input(t("ব্র্যান্ড","Brand"),f.brand,"edit-brand",{put(f.copy(brand=it))});Input("SKU",f.sku,"edit-sku",{put(f.copy(sku=it))})
          OutlinedTextField(f.description,{put(f.copy(description=it))},modifier=Modifier.fillMaxWidth().testTag("edit-desc"),label={Text(t("বিবরণ","Description"))},minLines=2)
          Selector(t("একক","Unit")+": "+f.unit,"edit-unit",SUPPLIER_FORM_UNIT_OPTIONS.map{it.first to it.first}){v,_->put(f.copy(unit=v))}
          Input(t("প্যাকের পরিমাণ","Pack size"),f.bundleSize,"edit-pack",{put(f.copy(bundleSize=it))},true);Input(t("ওজন (কেজি)","Weight (kg)"),f.weightKg,"edit-weight",{put(f.copy(weightKg=it))},true)
          for((title,images) in listOf(t("ছবি","Photos") to true,t("ভিডিও","Video") to false)){val list=if(images)d.photos else d.videos
             fun media(ids:List<String>)=vm.update(if(images)d.copy(photos=ids)else d.copy(videos=ids))
             Text(title,style=MaterialTheme.typography.titleMedium)
             if(list.isEmpty())Text(t("নথিভুক্ত নেই","None recorded"))
             list.forEachIndexed{i,v->Line(l.digits((i+1).toString()),v);if(i>0)TextButton({media(list.up(i))}){Text(t("এক ধাপ আগে","Move up"))};TextButton({media(list.filterNot{it==v})}){Text(t("তালিকা থেকে সরান","Detach from this listing"))}}
          }}
        if(stage=="terms")EditTermsPanel(d,vm::update,l)
     }
    }
 }}
}
@Composable private fun EditTermsPanel(d:EditTerms,update:(EditTerms)->Unit,l:ZylodLanguage){
 val t=l::choose;val f=d.form;fun form(v:SupplierFormsFormFields)=update(d.copy(form=v))
 var section by remember { mutableStateOf("base") }
 val controls=listOf("base" to t("মূল্য ও সীমা","Price and limits"),"options" to (t("বিকল্প","Options")+" ("+l.digits(d.options.size.toString())+")"),"tiers" to (t("মূল্যের স্তর","Price tiers")+" ("+l.digits(d.bands.size.toString())+")"),"specs" to (t("বৈশিষ্ট্য","Specifications")+" ("+l.digits(d.specs.size.toString())+")"))
 Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(4.dp)){
   controls.chunked(2).forEach{pair->Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){pair.forEach{(id,label)->FilterChip(selected=section==id,onClick={section=id},label={Text(label)},modifier=Modifier.weight(1f).heightIn(min=48.dp).testTag("edit-section-"+id))}}}
 }
 when(section){
 "base"->{
 Input(t("সাধারণ মূল্য (৳)","Base price (BDT)"),f.basePrice,"edit-price",{form(f.copy(basePrice=it))},true)
 Input(t("ন্যূনতম অর্ডার","Minimum order"),f.moq,"edit-moq",{form(f.copy(moq=it))},true)
 Input(t("সর্বোচ্চ অর্ডার (ঐচ্ছিক)","Maximum order (optional)"),f.maxOrderQty,"edit-max",{form(f.copy(maxOrderQty=it))},true)
 if(d.options.isEmpty())Input(t("স্টক","Stock"),f.stockQuantity,"edit-stock",{form(f.copy(stockQuantity=it))},true)
 Input(t("কম স্টকের সীমা","Low-stock threshold"),f.stockAlertThreshold,"edit-threshold",{form(f.copy(stockAlertThreshold=it))},true)
 TextButton({form(f.copy(isCustomizable=!f.isCustomizable))}){Text(if(f.isCustomizable)t("কাস্টমাইজ করা যায়","Customizable")else t("কাস্টমাইজ করা যায় না","Not customizable"))}
}
 "options"->{
 d.options.forEachIndexed{i,row->val v=row.value;fun put(a:SupplierFormsVariantRow)=update(d.copy(options=d.options.repl(i,row.copy(value=a))))
    Text(t("বিকল্প ","Option ")+l.digits((i+1).toString()));Input(t("ধরন","Type"),v.variantName,"edit-opt-name-"+i,{put(v.copy(variantName=it))});Input(t("মান","Value"),v.variantValue,"edit-opt-value-"+i,{put(v.copy(variantValue=it))})
    Input("SKU",v.sku,"edit-opt-sku-"+i,{put(v.copy(sku=it))});Input(t("বিকল্পের মজুত","Option stock"),v.stockQuantity,"edit-opt-stock-"+i,{put(v.copy(stockQuantity=it))},true);Input(t("আলাদা মূল্য","Override price"),v.priceOverride,"edit-opt-price-"+i,{put(v.copy(priceOverride=it))},true)
    Link(t("এই বিকল্প বাদ দিন","Remove this option"),"edit-remove-option-"+i){update(d.copy(options=d.options.filterIndexed{j,_->j!=i}))}}
 Link(t("বিকল্প যোগ করুন","Add option"),"edit-add-option"){update(d.copy(options=d.options+EditOption()))}
}
 "tiers"->{
 d.bands.forEachIndexed{i,row->val v=row.value;fun put(a:SupplierFormsTierRow)=update(d.copy(bands=d.bands.repl(i,row.copy(value=a))))
    Text(t("মূল্যের স্তর ","Tier ")+l.digits((i+1).toString()));Input(t("সর্বনিম্ন","Minimum"),v.minQty,"edit-tier-min-"+i,{put(v.copy(minQty=it))},true);Input(t("সর্বোচ্চ","Maximum"),v.maxQty,"edit-tier-max-"+i,{put(v.copy(maxQty=it))},true);Input(t("প্রতি এককের মূল্য","Unit price"),v.pricePerUnit,"edit-tier-price-"+i,{put(v.copy(pricePerUnit=it))},true)
    Link(t("এই স্তর বাদ দিন","Remove this tier"),"edit-remove-tier-"+i){update(d.copy(bands=d.bands.filterIndexed{j,_->j!=i}))}}
 Link(t("মূল্যের স্তর যোগ করুন","Add tier"),"edit-add-tier"){update(d.copy(bands=d.bands+EditBand()))}
}
 "specs"->{
 d.specs.forEachIndexed{i,row->val v=row.value;fun put(a:AuthorSpec)=update(d.copy(specs=d.specs.repl(i,row.copy(value=a))))
    Input(t("বৈশিষ্ট্যের নাম","Specification name"),v.specName,"edit-spec-name-"+i,{put(v.copy(specName=it))});Input(t("বৈশিষ্ট্যের মান","Specification value"),v.specValue,"edit-spec-value-"+i,{put(v.copy(specValue=it))})
    if(i>0)Link(t("এক ধাপ আগে","Move up"),"edit-spec-up-"+i){update(d.copy(specs=d.specs.up(i)))}
    Link(t("বৈশিষ্ট্য বাদ দিন","Remove this specification"),"edit-remove-spec-"+i){update(d.copy(specs=d.specs.filterIndexed{j,_->j!=i}))}}
 if(d.specs.size<48)Link(t("বৈশিষ্ট্য যোগ করুন","Add specification"),"edit-add-spec"){update(d.copy(specs=d.specs+EditSpec()))}
 }
 }
}
