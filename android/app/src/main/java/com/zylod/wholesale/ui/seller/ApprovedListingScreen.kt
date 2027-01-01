package com.zylod.wholesale.ui.seller

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ui.auth.AuthReferenceField
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.suppliercore.*
import com.zylod.wholesale.ui.theme.*
import kotlinx.serialization.json.*

private val steps=listOf("basics","media","variants","tiers","specs")
private fun name(l:ZylodLanguage,k:String)=when(k){
 "basics"->l.choose("পণ্যের মৌলিক তথ্য","Product basics");"media"->l.choose("পণ্যের ছবি ও ভিডিও","Images and video")
 "variants"->l.choose("ভ্যারিয়েন্ট ম্যাট্রিক্স","Variant matrix");"tiers"->l.choose("মূল্যের স্তর","Wholesale price tiers")
 "specs"->l.choose("স্পেসিফিকেশন ও প্রকাশ","Specifications and submission");"review"->l.choose("চূড়ান্ত পর্যালোচনা","Final review")
 "receipt"->l.choose("জমার মূল রসিদ","Original filing");else->l.choose("নতুন পাইকারি পণ্য তালিকাভুক্ত করুন","List a wholesale product")
}
@Composable internal fun Line(label:String,value:String,tag:String=""){
 ListItem(headlineContent={Text(value,fontWeight=FontWeight.SemiBold)},overlineContent={Text(label)},modifier=Modifier.fillMaxWidth().testTag(tag))
}
@Composable internal fun Link(label:String,tag:String,action:()->Unit){
 OutlinedButton(action,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag),shape=RoundedCornerShape(10.dp)){Text(label)}
}
@Composable internal fun Input(label:String,v:String,tag:String,update:(String)->Unit,num:Boolean=false){
 AuthReferenceField(label,v,update,"","author-"+tag,keyboard=if(num)KeyboardType.Decimal else KeyboardType.Text)
}
internal fun <T> List<T>.repl(i:Int,v:T)=mapIndexed{n,x->if(n==i)v else x}
internal fun <T> List<T>.up(i:Int)=toMutableList().apply{if(i in 1 until size)add(i-1,removeAt(i))}
@Composable internal fun Selector(label:String,tag:String,options:List<Pair<String,String>>,onPick:(String,String)->Unit){
 val l=LocalZylodLanguage.current;var open by remember{mutableStateOf(false)};var q by remember{mutableStateOf("")}
 Link(label,"author-"+tag){open=true;q=""}
 if(open)AlertDialog(onDismissRequest={open=false},title={Text(label)},text={
    Column{OutlinedTextField(q,{q=it},label={Text(l.choose("খুঁজুন","Find"))},singleLine=true,modifier=Modifier.fillMaxWidth())
       val result=options.filter{it.second.contains(q.trim(),ignoreCase=true)}
       LazyColumn(Modifier.fillMaxWidth().heightIn(max=340.dp)){items(result,key={it.first}){(id,title)->TextButton({onPick(id,title);open=false},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("author-option-"+id)){Text(title)}}}
       if(result.isEmpty())Text(l.choose("মেলেনি।","No matches."))}
 },confirmButton={TextButton({open=false}){Text(l.choose("বন্ধ করুন","Close"))}})
}
@Composable internal fun ApprovedListingScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val uri=remember(query){Uri.parse("https://author.invalid/?"+query.removePrefix("?"))}
 val entry=if(uri.queryParameterNames.all{it=="view"&&uri.getQueryParameters(it).size==1})uri.getQueryParameter("view")?:"landing" else "invalid"
 val vm:ApprovedListingViewModel=viewModel(key="approved-listing-author"){ApprovedListingViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 val pick=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){vm.picked(it)}
 var menu by remember(entry){mutableStateOf(false)}
 DisposableEffect(entry){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){menu=false;vm.enter(entry)}}
    auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);vm.enter(entry)
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 val d=s.draft;val f=d.form;val stage=s.step;val g=s.gate;val pending=s.pending;val asset=s.pendingAsset
 fun change(f2:SupplierFormsFormFields){vm.change(d.copy(form=f2))}
 fun back(){when{menu->menu=false;s.busy||pending!=null||asset!=null->onBack?.invoke();s.selected!=null->vm.cancelPick();stage!="landing"&&g!=null->vm.step("landing");else->onBack?.invoke()}}
 BackHandler(onBack!=null){back()}
 val action=when{pending!=null->if(s.original!=null)t("রসিদ রেখে শেষ করুন","Finish with original")else if(s.absent)t("খসড়ায় ফিরুন","Return to draft")else t("মূল রসিদ আবার পড়ুন","Read original again")
  asset!=null->if(s.savedAsset!=null)t("খসড়ায় এই ফাইল যুক্ত করুন","Attach this file to draft")else if(s.absentAsset)t("গ্যালারিতে ফিরুন","Back to gallery")else t("আপলোডের মূল রসিদ পড়ুন","Read upload original")
  g==null->if(s.issue=="login")t("প্রবেশ করুন","Sign in")else t("আবার দেখুন","Try again")
  s.selected!=null->t("প্রকাশ্য ফাইল হিসেবে আপলোড করুন","Confirm public upload")
  stage=="review"->t("নিশ্চিত করে পর্যালোচনায় জমা দিন","Confirm and submit for review")
  stage=="specs"->t("পর্যালোচনা দেখুন","Review listing");stage=="landing"->t("খসড়া সংরক্ষণ","Save draft");else->t("পরবর্তী ধাপ","Next step")}
 fun primary(){when{pending!=null->if(s.original!=null||s.absent)vm.finish()else vm.recover();asset!=null->if(s.savedAsset!=null||s.absentAsset)vm.finishAsset(s.savedAsset!=null)else vm.recover()
   g==null->if(s.issue=="login")openPage("login","")else vm.enter(entry);s.selected!=null->vm.upload();stage=="review"->vm.confirm();stage=="specs"->vm.review()
   stage=="landing"->vm.saveAndAdvance();else->vm.step(steps.getOrElse(steps.indexOf(stage)+1){"specs"})}}
 key(stage,asset?.key,pending?.key,s.selected!=null){AuthReferenceFrame(t("পণ্য যোগ করুন","Add product"),::back,action,::primary,busy=s.busy,onMore=if(g!=null&&pending==null&&asset==null)({menu=!menu})else null){
    if(menu){(listOf("landing")+steps).forEach{k->Link(name(l,k),"author-nav-"+k){menu=false;vm.step(k)}}}
    Text(name(l,stage),Modifier.testTag("author-"+stage),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    if(s.issue!=null){val msg=when(s.issue){
      "login"->t("নিজের বিক্রেতা হিসাবে প্রবেশ করুন।","Sign in with your supplier account.")
      "approval"->t("শুধু বাজারে অনুমোদিত বিক্রেতা পণ্য জমা দিতে পারেন।","An approved marketplace supplier is required.")
      "scope","missing"->t("এই পাতার ঠিকানা বা রেকর্ড মেলেনি।","The requested page or record was not found.")
      "fields","terms"->t("তথ্য সংশোধন করুন। নাম, বিভাগ, বিবরণ, মূল্য, ক্রয়সীমা ও মজুত যাচাই করুন।","Check the name, category, description, buying limits, stock and pricing.")
      "categories"->t("বাজারের বিভাগ পড়া যায়নি।","Could not load catalog categories.")
      "changed","review"->t("জমার আগে বর্তমান শর্ত আবার মিলিয়ে নিন।","Review the current terms before filing.")
      "original"->t("মূল রসিদ এখনও মেলেনি। আবার পড়লে নতুন কিছু জমা হবে না।","Original not confirmed. Reading it again cannot file another.")
      "storage","draft"->t("এই যন্ত্রে নিরাপদে সংরক্ষণ করা যায়নি।","Could not save securely on this device.")
      else->t("তথ্য নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।","The information could not be confirmed. Try again.")
    };Text(msg,Modifier.testTag("author-problem-"+s.issue),color=MaterialTheme.colorScheme.error)
    if(s.fields.isNotEmpty()){val sections=s.fields.map{when{it.startsWith("specifications")->"specs";it.startsWith("variants")->"variants";it.startsWith("priceTiers")->"tiers";it in setOf("name","categoryId","sku","unit","bundleSize","brand","weightKg")->"basics";else->"landing"}}.distinct()
       sections.forEach{k->Link(name(l,k),"author-fix-"+k){vm.step(k)}}}}
    when{
      pending!=null->{val r=s.original;when{r!=null->{val p=r.data;Text(t("পর্যালোচনায় জমা হয়েছে; এটি প্রকাশ বা অনুমোদন নয়।","Filed for review, not published or approved."),Modifier.testTag("author-original-matched"));Line(t("পণ্যের পরিচয়","Listing ID"),p.getValue("id").jsonPrimitive.content)
         Line(t("মূল জমার পণ্য","Originally filed"),p.getValue("name").jsonPrimitive.content);ReadTerms(p,l)}
         s.absent->Text(t("এই রসিদে কোনো জমা পাওয়া যায়নি।","No original filing found for this receipt."),Modifier.testTag("author-original-absent"))
         else->Text(t("শুধু মূল রসিদ যাচাই করা হচ্ছে।","Checking the original, not resubmitting."))}}
      asset!=null->{val a=s.savedAsset;if(a!=null){Text(t("প্রকাশ্য ফাইলের মূল রসিদ মিলেছে। এখনও তালিকায় যুক্ত হয়নি।","Original public upload confirmed. It is not attached to a listing."),Modifier.testTag("author-media-matched"));Line(t("ফাইল","Asset"),a.assetId);Link(t("যুক্ত না করে ফিরুন","Leave unattached"),"author-leave-asset"){vm.finishAsset(false)}}
        else if(s.absentAsset)Text(t("এই আপলোডের রসিদ পাওয়া যায়নি।","No original upload found.")) }
      g==null->Unit
      stage=="landing"->{Line(t("দোকান","Store"),g.supplier.companyName)
        Link(t("পণ্যের ছবি ও ভিডিও","Product images and video"),"author-open-media"){vm.step("media")}
        Input(t("পণ্যের নাম","Product name"),f.name,"name",{change(f.copy(name=it))})
        Link(f.categoryLabel.ifBlank{t("ক্যাটাগরি বাছুন","Choose category")},"author-open-basics"){vm.step("basics")}
        Input(t("মূল্য (প্রতি প্যাক বা একক)","Price per pack or unit"),f.basePrice,"price",{change(f.copy(basePrice=it))},true)
        Input(t("ন্যূনতম অর্ডার","Minimum order"),f.moq,"moq",{change(f.copy(moq=it))},true)
        if(!supplierListingHasVariants(d.variants))Input(t("স্টক","Stock"),f.stockQuantity,"stock",{change(f.copy(stockQuantity=it))},true)
        else Line(t("স্টক","Stock"),t("ভ্যারিয়েন্টের মজুত থেকে গণনা হবে","Calculated from option stock"))
        OutlinedTextField(f.description,{change(f.copy(description=it))},label={Text(t("বিবরণ","Description"))},modifier=Modifier.fillMaxWidth().testTag("author-desc"),minLines=2)
        steps.forEach{k->Link(name(l,k),"author-step-"+k){vm.step(k)}}}
      stage=="basics"->{Input(t("নাম","Name"),f.name,"basic-name",{change(f.copy(name=it))})
        Selector(f.categoryLabel.ifBlank{t("ক্যাটাগরি","Category")},"category",s.categories){id,label->change(f.copy(categoryId=id,categoryLabel=label))}
        val names=listOf(t("পিস","Piece"),t("ডজন","Dozen"),t("কেজি","Kilogram"),t("কার্টন","Carton"),t("বক্স","Box"),t("সেট","Set"),t("বান্ডল","Bundle"))
        val units=SUPPLIER_FORM_UNIT_OPTIONS.mapIndexed{i,v->v.first to names[i]};Selector(t("একক: ","Unit: ")+units.firstOrNull{it.first==f.unit}?.second.orEmpty(),"unit",units){v,_->change(f.copy(unit=v))}
        Input(t("প্যাক সাইজ (প্রতি প্যাকে একক)","Pack size (units per pack)"),f.bundleSize,"pack",{change(f.copy(bundleSize=it))},true)
        Input(t("ব্র্যান্ড (ঐচ্ছিক)","Brand (optional)"),f.brand,"brand",{change(f.copy(brand=it))})
        Input(t("পণ্য কোড (SKU)","Listing SKU"),f.sku,"sku",{change(f.copy(sku=it))})
        Input(t("প্যাকের ওজন, কেজি (ঐচ্ছিক)","Pack weight in kg (optional)"),f.weightKg,"weight",{change(f.copy(weightKg=it))},true)}
      stage=="media"->MediaEditor(s,vm,l,{pick.launch((imageAssetTypes+videoAssetTypes).toTypedArray())})
      stage=="variants"->OptionEditor(d,vm::change,l)
      stage=="tiers"->TierEditor(d,vm::change,l)
      stage=="specs"->SpecEditor(d,vm::change,l)
      stage=="review"->{val p=s.preview;if(p!=null){Text(g.supplier.companyName,Modifier.testTag("author-preview"));Line(t("ক্যাটাগরি","Category"),p.categoryPath.joinToString(" › "){it.name});ReadTerms(p.payload,l)
        Text(t("জমা দিলেও পণ্য প্রকাশ হবে না। বাজারের পর্যালোচনা আলাদা।","Submission doesn't publish this product. Marketplace review is separate."))
        Link(t("জমা না দিয়ে সম্পাদনা করুন","Edit without submitting"),"author-preview-cancel"){vm.step("specs")}}}
    }
 }}}
