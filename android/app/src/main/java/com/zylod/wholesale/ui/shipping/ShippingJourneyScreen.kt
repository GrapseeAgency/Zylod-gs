package com.zylod.wholesale.ui.shipping

import android.content.SharedPreferences
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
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
import com.zylod.wholesale.data.api.AddressDto
import com.zylod.wholesale.ui.home.homeNumber
import com.zylod.wholesale.ui.logistics.FreightResult
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.ZylodLanguage

@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun ShippingJourneyScreen(methods:Boolean,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
    val route=remember(query){ShippingRoute.parse(query)};val ctx=LocalContext.current.applicationContext
    val vm:ShippingJourneyViewModel=viewModel(key="native-shipping-selector-"+methods+"-"+query){ShippingJourneyViewModel(ctx,route,methods)}
    val s by vm.state.collectAsStateWithLifecycle();val l=LocalZylodLanguage.current;val t=l::choose
    DisposableEffect(vm){
        val prefs=ZylodApp.instance.securePrefs
        val changed=SharedPreferences.OnSharedPreferenceChangeListener{_,key->if(key=="auth_token")vm.load()}
        prefs.registerOnSharedPreferenceChangeListener(changed);vm.load()
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(changed)}
    }
    val button=Modifier.fillMaxWidth().heightIn(min=48.dp)
    val heading=if(methods)t("ডেলিভারি পদ্ধতি","Delivery methods") else t("ডেলিভারি ঠিকানা","Delivery address")
    var menu by remember(vm){mutableStateOf(false)}
    Scaffold(topBar={TopAppBar(title={Text(heading)},navigationIcon={if(onBack!=null)IconButton(onClick=onBack){Icon(Icons.AutoMirrored.Outlined.ArrowBack,t("ফিরে যান","Back"))}},
        actions={if(s.read){Box{IconButton(onClick={menu=true}){Icon(Icons.Outlined.MoreHoriz,t("ঠিকানার বিকল্প","Address options"))}
            DropdownMenu(menu,{menu=false}){s.chosenAddress?.id?.let{id->DropdownMenuItem(text={Text(t("নির্বাচিত ঠিকানা সম্পাদনা","Edit selected address"))},onClick={menu=false;open("edit-address","addressId="+Uri.encode(id))})}
                DropdownMenuItem(text={Text(t("ঠিকানার তালিকা","Address book"))},onClick={menu=false;open("address-book","")})}}}})},
        bottomBar={
            val available=s.chosenAddress!=null && !s.busy && s.problem==null && (!methods || s.groups.isNotEmpty())
            if(s.read && s.chosenAddress!=null && (!methods||route.ids!=null)){
                Surface(tonalElevation=1.dp){Button(onClick={vm.continueWithAddress(open)},enabled=available,
                    modifier=Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=16.dp,vertical=8.dp).heightIn(min=48.dp).testTag("shipping-journey-continue")){
                    Text(if(methods)t("চেকআউটে আবার যাচাই করুন","Review again at checkout")else t("ঠিকানা নিশ্চিত করুন","Confirm address"))
                }}
            }
        }){pad->LazyColumn(Modifier.fillMaxSize().padding(pad).testTag(if(methods)"delivery-quote-journal" else "delivery-address-book"),
            contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            if(s.busy)item("loading"){LinearProgressIndicator(Modifier.fillMaxWidth())}
            s.problem?.let{err->item("problem"){
                Text(err.label(l),color=MaterialTheme.colorScheme.error)
                when(err){
                    ShippingProblem.Login->OutlinedButton(onClick={open("login","")},modifier=button){Text(t("ক্রেতা হিসেবে লগইন","Buyer sign-in"))}
                    ShippingProblem.Cart,ShippingProblem.Invalid->OutlinedButton(onClick={open("cart","")},modifier=button){Text(t("কার্টে পণ্য বেছে নিন","Select cart lines"))}
                    ShippingProblem.Changed,ShippingProblem.NeedAddress->if(methods)OutlinedButton(onClick={open("shipping-address",ShippingRoute(route.ids).query())},modifier=button){Text(t("অন্য ঠিকানা বেছে নিন","Choose a current address"))}
                    ShippingProblem.Unavailable,ShippingProblem.Limited->OutlinedButton(onClick=vm::load,modifier=button){Text(t("আবার চেষ্টা করুন","Retry"))}
                    ShippingProblem.Role->Unit
                }
            }}
            if(!methods && s.read){
                item("choose"){
                    Text(t("কোন ঠিকানায় অর্ডার পাবেন?","Where should the order arrive?"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                    Text(t("এই কোটের জন্য ঠিকানা বাছুন। এতে আপনার ডিফল্ট ঠিকানা বা পুরনো অর্ডার বদলাবে না।","Choose a destination for this quote. This does not change your default address or an earlier order."),style=MaterialTheme.typography.bodySmall)
                }
                if(s.addresses.isEmpty())item("empty"){Text(t("এখনো কোনো ডেলিভারি ঠিকানা সংরক্ষিত নেই।","No delivery addresses are saved."))}
                items(s.addresses,key={it.id!!}){a->OutlinedCard(Modifier.fillMaxWidth(),shape=RoundedCornerShape(12.dp),border=BorderStroke(if(a.id==s.selected)2.dp else 1.dp,if(a.id==s.selected)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                    Row(Modifier.fillMaxWidth().heightIn(min=64.dp).selectable(selected=a.id==s.selected,enabled=!s.busy,role=Role.RadioButton,onClick={vm.chooseAddress(a.id!!)})
                        .padding(12.dp).testTag("shipping-address-"+a.id),verticalAlignment=Alignment.CenterVertically){
                        RadioButton(selected=a.id==s.selected,onClick=null);Spacer(Modifier.width(10.dp));Column{AddressContent(a,l)}
                    }
                }}
                item("add"){OutlinedButton(onClick={open("add-address","")},modifier=button.testTag("shipping-new-address")){Text(t("নতুন ঠিকানা","New address"))}}
            }
            if(methods && s.chosenAddress!=null){
                item("method-intro"){Text(t("সময় ও খরচ অনুযায়ী বাছুন","Choose by time and cost"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
                item("address"){OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp)){AddressContent(s.chosenAddress!!,l)
                    TextButton(onClick={open("shipping-address",ShippingRoute(route.ids,s.selected).query())},modifier=Modifier.heightIn(min=48.dp)){Text(t("ঠিকানা পরিবর্তন","Change address"))}
                }}}
                if(route.ids==null)item("need-lines"){
                    Text(t("নির্বাচিত কার্টের পণ্য ছাড়া চালানের ওজন ও ভাড়া নির্ধারণ করা যায় না।","Freight requires selected cart lines and their recorded supplier and weight."))
                    OutlinedButton(onClick={open("cart","")},modifier=button){Text(t("কার্টে পণ্য বেছে নিন","Choose cart lines"))}
                    s.chosenAddress?.district?.takeIf(String::isNotBlank)?.let{district->TextButton(onClick={open("shipping-calculator","district="+Uri.encode(district))},modifier=button){Text(t("নিজের ওজন দিয়ে আনুমানিক ভাড়া দেখুন","Estimate with your own weight"))}}
                }
                if(s.groups.isNotEmpty())item("shipments"){
                    Text(t("আলাদা সরবরাহকারীর চালান","Separate supplier shipments"),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    Text(t("বর্তমান কোট, বুকিং নয়। ভাড়া না বাছলে চেকআউটে আলাদা ভাড়ার শর্ত আপনাকে নিজে পর্যালোচনা করতে হবে।","These are current quotes, not bookings. Unselected freight requires separate, explicit review in checkout."),style=MaterialTheme.typography.bodySmall)
                }
                items(s.groups,key={it.supplier}){g->OutlinedCard(Modifier.fillMaxWidth().testTag("shipping-group-"+g.supplier)){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){
                    Text(g.name.ifBlank{t("সরবরাহকারী","Supplier")},fontWeight=FontWeight.Bold)
                    Text(l.digits(g.count.toString())+t("টি পণ্যের লাইন"," product lines")+
                        (g.weight?.let{" · "+l.digits(it.stripTrailingZeros().toPlainString())+t(" কেজি"," kg")}?:t(" · ওজন নথিভুক্ত নেই"," · recorded weight unavailable")))
                    val offers=g.result as? FreightResult.Quoted
                    if(offers==null){
                        Text(when(g.result){null->t("এই চালানের জেলা, ওজন বা পণ্যমূল্য যাচাই করা যায়নি। শূন্য ভাড়া ধরে নেওয়া হয়নি।","The district, weight or goods basis could not be verified. Freight is not assumed to be zero.")
                            FreightResult.NoRates->t("এই ঠিকানা ও ওজনের জন্য কোনো চালু ভাড়া নেই।","No current rates cover this destination and weight.")
                            FreightResult.Conflict->t("একাধিক নিয়মে ভাড়া মেলেনি। হার নিশ্চিত করা যায়নি।","Conflicting shipping rules prevent a confirmed rate.")
                            FreightResult.Limited->t("অনুরোধের সীমা শেষ। পরে আবার দেখুন।","Request limit reached. Check again later.")
                            else->t("চালানের কোট এখন আসেনি।","This shipment quote is unavailable.")})
                        TextButton(onClick=vm::load,enabled=!s.busy,modifier=Modifier.heightIn(min=48.dp)){Text(t("কোট আবার দেখুন","Refresh rates"))}
                    }else{
                        offers.rows.forEach{r->val chosen=s.picks[g.supplier]?.rate==r.rateId
                            Row(Modifier.fillMaxWidth().heightIn(min=48.dp).selectable(chosen,role=Role.RadioButton,onClick={vm.chooseRate(g.supplier,r.rateId)}).padding(vertical=4.dp),
                                verticalAlignment=Alignment.CenterVertically){RadioButton(chosen,null);Spacer(Modifier.width(8.dp));Column{
                                Text(r.methodName.orEmpty()+" · ৳"+homeNumber(requireNotNull(r.price),l));r.estimatedDays?.takeIf(String::isNotBlank)?.let{Text(l.digits(it),style=MaterialTheme.typography.bodySmall)}
                            }}}
                        if(s.picks.containsKey(g.supplier))TextButton(onClick={vm.chooseRate(g.supplier,null)},modifier=Modifier.heightIn(min=48.dp)){Text(t("পছন্দ সরান","Clear choice"))}
                    }
                }}}
            }
        }}
}
@Composable private fun AddressContent(a:AddressDto,l:ZylodLanguage){
    Text(a.label?.takeIf(String::isNotBlank)?:l.choose("ঠিকানা","Address"),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
    if(a.isDefault)Text(l.choose("ডিফল্ট ঠিকানা","Default address"),color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.labelMedium)
    listOf(a.contactName,a.addressLine1,a.addressLine2,a.upazila,listOfNotNull(a.city?.takeIf(String::isNotBlank),a.district?.takeIf(String::isNotBlank)).distinct().joinToString(", "),
        a.postalCode,a.contactPhone).filterNotNull().filter(String::isNotBlank).forEach{Text(l.digits(it))}
}
private fun ShippingProblem.label(l:ZylodLanguage)=l.choose(when(this){
    ShippingProblem.Login->"ঠিকানার জন্য ক্রেতা অ্যাকাউন্টে প্রবেশ করুন।";ShippingProblem.Role->"ডেলিভারি নির্বাচন ক্রেতা অ্যাকাউন্টের জন্য।"
    ShippingProblem.Invalid->"ঠিকানা বা নির্বাচিত পণ্যের লিংকটি ঠিক নয়।";ShippingProblem.NeedAddress->"আগে একটি সংরক্ষিত ঠিকানা বেছে নিন।"
    ShippingProblem.Changed->"আগের নির্বাচিত ঠিকানা বদলেছে বা আর নেই। বর্তমান ঠিকানা আবার বেছে নিন।"
    ShippingProblem.Cart->"নির্বাচিত পণ্য বা শর্ত বদলেছে। কার্ট আবার পর্যালোচনা করুন।";ShippingProblem.Limited->"অনুরোধের সীমা শেষ। কিছুক্ষণ পরে চেষ্টা করুন।"
    ShippingProblem.Unavailable->"বর্তমান ঠিকানা যাচাই করা যায়নি। পুরনো ব্যক্তিগত তথ্য ব্যবহার করা হয়নি।"
},when(this){ShippingProblem.Login->"Buyer sign-in is required to read addresses.";ShippingProblem.Role->"Delivery selection requires a buyer account."
    ShippingProblem.Invalid->"The destination or cart selection link is invalid.";ShippingProblem.NeedAddress->"Choose a saved address first."
    ShippingProblem.Changed->"The earlier address changed or is no longer available. Review a current address."
    ShippingProblem.Cart->"The selected cart rows or terms changed. Review your cart.";ShippingProblem.Limited->"Request limit reached. Please try later."
    ShippingProblem.Unavailable->"The current address book could not be verified. No old private data was used."})
