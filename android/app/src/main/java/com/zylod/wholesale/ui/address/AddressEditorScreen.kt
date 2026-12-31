package com.zylod.wholesale.ui.address

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.AddressDto
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.ZylodLanguage

private val paper=Color(0xfffbfaf9);private val card=Color(0xfffefdfc);private val red=Color(0xffc90019);private val line=Color(0xffe6e0db);private val ink=Color(0xff1c130c)
@Composable internal fun AddressEditorScreen(page:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val target=remember(page,query){AddressDestination.parse(page,query)}
 val vm:AddressEditorViewModel=viewModel(key="versioned-address-"+page+"-"+query){AddressEditorViewModel(ctx,target)}
 val s by vm.state.collectAsStateWithLifecycle();val l=LocalZylodLanguage.current;val t=l::choose
 var area by remember(vm){mutableStateOf(false)};var menu by remember(vm){mutableStateOf(false)}
 DisposableEffect(vm){
  // Previous app revisions stored an account-unqualified offline copy. It is never opened here.
  ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE).edit().remove("native_addresses_cache").apply()
  val prefs=ZylodApp.instance.securePrefs;val sub=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"){area=false;menu=false;vm.load()}}
  prefs.registerOnSharedPreferenceChangeListener(sub);vm.load();onDispose{prefs.unregisterOnSharedPreferenceChangeListener(sub)}
 }
 val reviewing=s.reviewed!=null;val result=s.saved.receipt;val pending=s.saved.pending
 BackHandler(enabled=area || reviewing&&!s.busy){if(area)area=false else vm.cancelReview()}
 val title=when(target.kind){"create"->t("নতুন ঠিকানা","New address");"edit"->t("ঠিকানা সম্পাদনা","Edit address");else->t("ঠিকানার তালিকা","Address book")}
 fun back(){when{area->area=false;reviewing&&!s.busy->vm.cancelReview();else->onBack?.invoke()}}
 val action=when{
  s.busy->null
  result!=null->t("ঠিক আছে","Done") to {if(vm.acknowledgeReceipt()){if(onBack!=null)onBack() else open("address-book","")}}
  pending!=null->if(s.canRetry)t("একই অনুরোধ আবার পাঠান","Retry the original request") to {vm.send()} else t("আগের রসিদ যাচাই করুন","Check original receipt") to {vm.send(true)}
  s.needsRefresh->t("বর্তমান ঠিকানা আবার পড়ুন","Read the current address") to vm::load
  !s.read||s.version.isNullOrBlank()||s.issue in setOf(AddressProblem.Missing,AddressProblem.Invalid,AddressProblem.Denied)->null
  area->t("নির্বাচন করুন","Done") to {area=false}
  reviewing->t("নিশ্চিত করুন","Confirm") to {vm.send()}
  target.kind=="book"->t("নতুন ঠিকানা","New address") to {open("add-address","")}
  else->(if(target.kind=="create")t("ঠিকানা সংরক্ষণ","Save address")else t("পরিবর্তন সংরক্ষণ","Save changes")) to {vm.review(target.kind)}
 }
 Scaffold(containerColor=paper,contentColor=ink,topBar={
  Column{Row(Modifier.fillMaxWidth().heightIn(min=54.dp).padding(horizontal=8.dp),verticalAlignment=Alignment.CenterVertically){
   IconButton(onClick=::back){Icon(Icons.AutoMirrored.Outlined.ArrowBack,t("ফিরে যান","Back"))}
   Text(title,Modifier.weight(1f),fontSize=18.sp,fontWeight=FontWeight.Bold)
   Box{IconButton(onClick={menu=true}){Icon(Icons.Outlined.MoreHoriz,t("অন্য বিকল্প","More options"))}
    DropdownMenu(menu,{menu=false}){DropdownMenuItem(text={Text(t("ঠিকানা তালিকা","Address book"))},onClick={menu=false;open("address-book","")})
     if(!s.busy)DropdownMenuItem(text={Text(t("বর্তমান তথ্য পড়ুন","Refresh current records"))},onClick={menu=false;vm.load()})}}
  };HorizontalDivider(color=line)}
 },bottomBar={if(action!=null)Surface(color=card){Column{HorizontalDivider(color=line)
  Button(onClick=action.second,colors=ButtonDefaults.buttonColors(containerColor=red),shape=RoundedCornerShape(12.dp),
   modifier=Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=14.dp,vertical=10.dp).heightIn(min=48.dp).testTag("address-primary")){
   Text(action.first,fontWeight=FontWeight.Bold,color=Color.White)
  }}}}){padding->
  LazyColumn(Modifier.fillMaxSize().padding(padding).testTag("native-address-"+target.kind),contentPadding=PaddingValues(horizontal=14.dp,vertical=15.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
   if(s.busy)item("busy"){LinearProgressIndicator(Modifier.fillMaxWidth())}
   s.issue?.let{p->item("issue"){
    Text(p.label(l)+(s.badField?.let{" · "+fieldName(it,l)}?:""),color=if(p==AddressProblem.Absent)ink else red)
    if(p==AddressProblem.Login)TextButton(onClick={open("login","")},modifier=Modifier.heightIn(min=48.dp).testTag("address-sign-in")){Text(t("লগইন করুন","Sign in"))}
    else if(p in setOf(AddressProblem.Unavailable,AddressProblem.Unsupported,AddressProblem.Limited,AddressProblem.Storage)&&pending==null)
     TextButton(onClick=vm::load,modifier=Modifier.heightIn(min=48.dp)){Text(t("আবার পড়ুন","Retry"))}
    else if(p==AddressProblem.Missing||p==AddressProblem.Invalid)TextButton(onClick={open("address-book","")}){Text(t("ঠিকানা তালিকা","Open address book"))}
   }}
   when{
    result!=null->{
     item("receipt"){Header(t("ঠিকানা সংরক্ষণ ফল","Address operation receipt"));Text(when(result.action){"delete"->t("মুছে ফেলার রসিদ পাওয়া গেছে।","Deletion was recorded.");"default"->t("ডিফল্ট নির্বাচনের রসিদ পাওয়া গেছে।","The default selection was recorded.");else->t("ঠিকানার সার্ভার রসিদ পাওয়া গেছে।","An address receipt was received from the server.")})
      Text(if(s.currentConfirmed)t("বর্তমান তালিকাতেও ফল মিলে গেছে।","The current address book matches the receipt.")else t("এটি আগের কাজের রসিদ। বর্তমান অবস্থার সঙ্গে মিল নিশ্চিত হয়নি।","This is the original receipt. The current record has not been confirmed to match."),modifier=Modifier.testTag(if(s.currentConfirmed)"address-current-match" else "address-current-unknown"))
      if(!s.currentConfirmed)TextButton(onClick=vm::load,modifier=Modifier.heightIn(min=48.dp).testTag("address-refresh-receipt")){Text(t("মূল রসিদ রেখে বর্তমান তালিকা পড়ুন","Read current list without re-filing"))}}
     if(s.currentConfirmed && result.deleted!=true)s.book.singleOrNull{it.id==result.addressId}?.let{a->item("actual"){RowSummary(a,l)}}
     if(target.kind=="create")item("new"){TextButton(onClick=vm::resetSaved){Text(t("আরেকটি নতুন ঠিকানা","Start another address"))}}
     else if(target.kind=="edit"&&result.deleted!=true)item("again"){TextButton(onClick=vm::resetSaved){Text(t("বর্তমান ঠিকানা সম্পাদনা করুন","Edit the current address"))}}
    }
    pending!=null->item("frozen"){Header(t("আগের জমার অবস্থা","Earlier submission"));Text(t("সময়সীমা পার হওয়া মানেই সফল বা ব্যর্থ নয়। রসিদ খোঁজায় নতুন ঠিকানা বা পরিবর্তন তৈরি হয় না।","A timeout is not success or rejection. Looking up the receipt cannot create or change an address."))}
    !s.read||s.needsRefresh||target.kind=="edit"&&s.original==null->Unit
    target.kind=="book"->{
     item("book-heading"){Header(t("সংরক্ষিত ঠিকানা","Saved addresses"))}
     if(s.book.isEmpty())item("empty"){Text(t("এখনো কোনো ঠিকানা নেই।","No addresses are saved."))}
     items(s.book,key={it.id!!}){a->OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp)){RowSummary(a,l);TextButton(onClick={open("edit-address","addressId="+Uri.encode(a.id))},modifier=Modifier.heightIn(min=48.dp).testTag("address-edit-"+a.id)){Text(t("সম্পাদনা","Edit"))}}}}
    }
    reviewing->{
     val b=s.reviewed!!
     item("review"){Header(when(b.action){"delete"->t("ঠিকানা মুছুন","Delete address");"default"->t("ডিফল্ট ঠিকানা পরিবর্তন","Change default address");"edit"->t("পরিবর্তিত ঠিকানার পর্যালোচনা","Review updated address");else->t("ঠিকানা যাচাই","Review address")})
      if(s.original!=null){Text(t("বর্তমান ঠিকানা","Current address"),fontWeight=FontWeight.Bold);RowSummary(s.original!!,l)}
      if(b.action=="edit"||b.action=="create"){Text(t("সংরক্ষণের জন্য","To be saved"),fontWeight=FontWeight.Bold)
       for((key,v)in s.fields)if(v.isNotBlank())Text(fieldName(key,l)+": "+l.digits(v))}
      if(b.action=="default"||s.saved.makeDefault){val previous=s.book.singleOrNull{it.isDefault};Text(t("বর্তমান ডিফল্ট: ","Current default: ")+(previous?.label?:t("নেই","None")))}
      if(b.action=="delete")Text(t("শুধু এই সংরক্ষিত ঠিকানাটি মুছবেন। সক্রিয় চেকআউটে আবার ঠিকানা ও ভাড়া বেছে নিতে হবে।","Only the selected saved address will be deleted. Active checkout must review the destination and freight again."))
      if(b.action=="edit"||b.action=="delete")Text(t("আগে রেকর্ড করা অর্ডারের ডেলিভারি ঠিকানা বদলাবে না।","Recorded order destinations will not change."))
      if(b.action=="edit" && b.address?.keys?.any{it in setOf("addressLine1","addressLine2","city","district","upazila","country","postalCode")}==true)
       Text(t("গন্তব্য বদলালে আগের মানচিত্র পিন রাখা হবে না।","Changing the destination clears an earlier map pin."))
      TextButton(onClick=vm::cancelReview){Text(t("ফিরে গিয়ে দেখুন","Go back and review"))}
     }
    }
    else->{
     if(area)item("area"){Header(t("জেলা ও শহর নির্বাচন","District and city"));Text(t("নিজের ঠিকানা লিখুন। নিচের পরামর্শ শুধু আপনার সংরক্ষিত ঠিকানা থেকে আসে, সরকারি এলাকা তালিকা নয়।","Enter your address. Suggestions below are from your own saved addresses, not an official geography directory."))}
     else item("intro"){Header(if(target.kind=="create")t("ডেলিভারির তথ্য নির্ভুলভাবে দিন","Enter accurate delivery details")else t("বিদ্যমান ডেলিভারি ঠিকানা পরিবর্তন করুন","Update your delivery address"))}
     val keys=if(area)listOf("district","upazila","city","postalCode")else addressCaps.keys.toList()
     items(keys,key={it}){key->
      val v=s.fields[key].orEmpty()
      Column{Text(fieldName(key,l),fontWeight=FontWeight.SemiBold,fontSize=14.sp)
       OutlinedTextField(value=v,onValueChange={vm.edit(key,it)},singleLine=key!="addressLine1"&&key!="addressLine2",enabled=!s.busy&&!s.version.isNullOrBlank(),
        shape=RoundedCornerShape(10.dp),isError=s.badField==key,keyboardOptions=KeyboardOptions(keyboardType=if(key=="contactPhone")KeyboardType.Phone else KeyboardType.Text),
        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("address-field-"+key))
       if(key=="district"&&!area)TextButton(onClick={area=true}){Text(t("জেলা ও শহর নির্বাচন","District and city"))}
       if(area){s.book.mapNotNull{a->addressFields(a)[key]?.takeIf(String::isNotBlank)}.distinct().take(6).forEach{choice->
        TextButton(onClick={vm.edit(key,choice)},modifier=Modifier.heightIn(min=48.dp)){Text(l.digits(choice))}}}
      }
     }
     if(!area){item("default"){Row(verticalAlignment=Alignment.CenterVertically){Checkbox(s.original?.isDefault==true||s.saved.makeDefault,onCheckedChange=vm::setDefault,enabled=s.original?.isDefault!=true&&!s.busy);Text(t("ডিফল্ট ঠিকানা","Default address"))}}
      if(target.kind=="edit"){if(s.original?.isDefault==false)item("choose-default"){OutlinedButton(onClick={vm.review("default")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t("ডিফল্ট হিসেবে বেছে নিন","Make default"))}}
       item("delete"){OutlinedButton(onClick={vm.review("delete")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("address-delete")){Text(t("ঠিকানা মুছুন","Delete address"),color=red)}}}
     }
    }
   }
  }
 }
}
@Composable private fun Header(title:String){Text(title,fontSize=20.sp,fontWeight=FontWeight.Bold,color=ink)}
@Composable private fun RowSummary(a:AddressDto,l:ZylodLanguage){
 Text(a.label.orEmpty(),fontWeight=FontWeight.Bold)
 if(a.isDefault)Text(l.choose("ডিফল্ট","Default"),color=red)
 listOf(a.contactName,a.companyName,a.addressLine1,a.addressLine2,a.upazila,listOfNotNull(a.city,a.district).distinct().joinToString(", "),a.postalCode,a.country,a.contactPhone).filterNotNull().filter(String::isNotBlank).forEach{Text(l.digits(it))}
}
private fun fieldName(k:String,l:ZylodLanguage)=when(k){
 "label"->l.choose("ঠিকানার নাম","Address label");"companyName"->l.choose("প্রতিষ্ঠান (ঐচ্ছিক)","Company (optional)");"contactName"->l.choose("প্রাপকের নাম","Recipient name");"contactPhone"->l.choose("মোবাইল নম্বর","Contact number");
 "district"->l.choose("জেলা","District");"upazila"->l.choose("উপজেলা (ঐচ্ছিক)","Upazila (optional)");"city"->l.choose("শহর","City");"postalCode"->l.choose("পোস্টকোড","Postal code");
 "addressLine1"->l.choose("সম্পূর্ণ ঠিকানা","Street address");"addressLine2"->l.choose("অতিরিক্ত ঠিকানা (ঐচ্ছিক)","Address line 2 (optional)");"country"->l.choose("দেশ","Country");else->k}
private fun AddressProblem.label(l:ZylodLanguage)=when(this){
 AddressProblem.Login->l.choose("নিজের ঠিকানা দেখতে লগইন করুন।","Sign in to see your addresses.");AddressProblem.Denied->l.choose("এই অ্যাকাউন্টের জন্য ঠিকানা সম্পাদনা চালু নেই।","Address editing is not available for this account.")
 AddressProblem.Invalid->l.choose("ঠিকানার লিংকটি সঠিক নয়।","Invalid address link.");AddressProblem.Missing->l.choose("নির্বাচিত ঠিকানাটি বর্তমান তালিকায় নেই।","The selected address is not in your current book.")
 AddressProblem.Unavailable->l.choose("বর্তমান ঠিকানার তালিকা যাচাই করা যায়নি।","Could not verify the current address book.");AddressProblem.Unsupported->l.choose("এই সার্ভারে সংস্করণভিত্তিক সম্পাদনা নেই; কিছু জমা দেওয়া হয়নি।","This server does not support reviewed address changes. Nothing was submitted.")
 AddressProblem.Changed->l.choose("ঠিকানা বা ডিফল্ট বদলেছে। বর্তমান তথ্য পড়ে আবার পর্যালোচনা করুন।","The address or default changed. Refresh and review again.");AddressProblem.InvalidForm->l.choose("সঠিক তথ্য দিন","Check this field");AddressProblem.NoChange->l.choose("সংরক্ষণের মতো পরিবর্তন নেই।","There are no changes to save.")
 AddressProblem.Unknown->l.choose("জমার চূড়ান্ত ফল জানা যায়নি।","The submission outcome is unknown.");AddressProblem.Absent->l.choose("এখনো এই জমার রসিদ নেই। একই অনুরোধ নিজে আবার পাঠাতে পারেন।","No receipt was found yet. You may retry the original request.");AddressProblem.Refused->l.choose("ঠিকানার তথ্য গ্রহণ করা হয়নি।","The address was rejected.")
 AddressProblem.Limited->l.choose("অনুরোধের সীমা শেষ; পরে চেষ্টা করুন।","Request limit reached. Try later.");AddressProblem.Linked->l.choose("গুদামের সাথে যুক্ত ঠিকানা। আগে গুদামের অন্য ঠিকানা বেছে নিন।","This address is linked to a warehouse. Change the warehouse address first.")
 AddressProblem.Storage->l.choose("ব্যক্তিগত খসড়া নিরাপদে সংরক্ষণ করা যায়নি।","Could not safely store the private draft.")
}
