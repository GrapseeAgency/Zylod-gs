package com.zylod.wholesale.ui.profile

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.finance.FinanceCacheKeys
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

@Composable internal fun ObserveOwnerProfile(vm:ProfileViewModel,session:Boolean=false){
 val ctx=LocalContext.current.applicationContext
 DisposableEffect(vm,session){
   val config=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val secure=ZylodApp.instance.securePrefs
   val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->if(key=="auth_token"||key=="native_base_url")vm.load(session)}
   config.registerOnSharedPreferenceChangeListener(listener);secure.registerOnSharedPreferenceChangeListener(listener);vm.load(session)
   onDispose{config.unregisterOnSharedPreferenceChangeListener(listener);secure.unregisterOnSharedPreferenceChangeListener(listener)}
 }
}
@Composable fun ProfileScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String=""){
 val ctx=LocalContext.current.applicationContext;val lang=LocalZylodLanguage.current;val t=lang::choose
 val section=when(query.trim().removePrefix("?")){"view=summary"->"summary";"view=quick"->"quick";else->"home"}
 val vm:ProfileViewModel=viewModel(key="owner-profile-088:"+section){ProfileViewModel(ctx)}
 val s by vm.state.collectAsStateWithLifecycle();ObserveOwnerProfile(vm)
 val p=s.profile?.takeIf{vm.active()};val title=t("আমার প্রোফাইল","My profile")
 val content:@Composable ColumnScope.()->Unit={
   when{
    s.busy->LinearProgressIndicator(Modifier.fillMaxWidth())
    s.guest||s.error==401->{Text(t("নিজের প্রোফাইল দেখতে লগইন করুন।","Sign in to see your profile."),Modifier.testTag("profile-guest"));AccountRow(t("লগইন","Sign in"),null,"LogIn","profile-login"){openPage("login","")}}
    p==null->{Text(t("বর্তমান প্রোফাইল পড়া যায়নি। আগের অ্যাকাউন্টের তথ্য দেখানো হচ্ছে না।","The current profile could not be read. No previous account data is displayed."));AccountRow(t("আবার চেষ্টা","Retry"),null,"RefreshCw","profile-retry"){vm.load()}}
    section=="summary"->{Text(t("অ্যাকাউন্টের সারাংশ","Account summary"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
      ProfileCard{
       ProfileFact(t("পরিচয়","Identity"),p.displayName()?:t("নাম নথিভুক্ত নেই","No recorded name"));ProfileFact(t("ধরন","Role"),roleLabel(p.userType))
       val business=if(p.userType=="buyer")p.buyerProfile?.businessName else if(p.userType=="supplier")p.supplierProfile?.companyName else null
       ProfileFact(t("ব্যবসা","Business"),business?.takeIf(String::isNotBlank)?:t("নথিভুক্ত নেই","Not recorded"))
       ProfileFact(t("ফোন যাচাই","Phone verification"),verifiedLabel(p.phone,p.phoneVerified()));ProfileFact(t("ইমেইল যাচাই","Email verification"),verifiedLabel(p.email,p.emailVerified()))
       if(p.userType=="buyer"&&p.buyerProfile!=null&&p.profileCompletionScope in setOf(null,"buyer_identity_record_only"))p.profileCompletionPct?.let{ProfileFact(t("ক্রেতা প্রোফাইলের নথিভুক্ত পূরণের হার","Recorded buyer profile completion"),lang.digits(it.toString())+"%")}
       if(p.userType=="supplier")ProfileFact(t("সরবরাহকারী যাচাই","Supplier review"),supplierReviewLabel(p.supplierProfile?.verificationStatus))
      }
      AccountRow(t("যাচাইয়ের অবস্থা","Verification details"),null,"Shield","profile-verification"){openPage("account-verification-badge","")}
      AccountRow(t("অ্যাকাউন্ট সেটিংস","Account settings"),null,"Settings","profile-settings"){openPage("account-settings","")}
    }
    section=="quick"->{Text(t("অ্যাকাউন্টের দ্রুত কাজ","Quick actions"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
      p.quickPages().forEach{id->AccountRoute(id,openPage)}
      if(p.quickPages().isEmpty())Text(t("এই ভূমিকায় ক্রেতা বা বিক্রেতার দ্রুত কাজ দেখানো হয় না।","Buyer and supplier shortcuts are not available for this role."))
      AccountRoute("help-center",openPage)
    }
    else->{
      Surface(onClick={openPage("my-profile","view=summary")},shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth().heightIn(min=76.dp).testTag("profile-summary")){
       Row(Modifier.padding(12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
        AvatarBadge(p);Column(Modifier.weight(1f)){Text(p.displayName()?:t("নাম নথিভুক্ত নেই","No recorded name"),fontWeight=FontWeight.Bold);Text(roleLabel(p.userType),style=MaterialTheme.typography.bodySmall)}
       }}
      if(p.userType=="buyer")Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        QuickTile(t("অর্ডার","Orders"),lang.digits(p.stats.totalOrders.toString()),Modifier.weight(1f),"profile-orders"){openPage("buyer-orders","")}
        QuickTile(t("ওয়ালেট","Wallet"),t("দেখুন","View"),Modifier.weight(1f),"profile-wallet"){openPage("my-wallet","")}
      }
      AccountRoute("profile-photo",openPage);AccountRoute("edit-profile",openPage)
      if(p.userType in setOf("buyer","supplier"))AccountRoute("business-profile",openPage)
      AccountRow(t("অ্যাকাউন্টের দ্রুত কাজ","Quick actions"),null,"Grid","profile-quick"){openPage("my-profile","view=quick")}
      AccountRoute("account-settings",openPage);AccountRoute("account-verification-badge",openPage);AccountRoute("help-center",openPage)
    }
   }
 }
 if(section!="home")AuthReferenceFrame(title,onBack,t("ফিরে যান","Back"),{onBack?.invoke()},content=content)
 else Scaffold(contentWindowInsets=WindowInsets(0,0,0,0),topBar={
    Row(Modifier.fillMaxWidth().heightIn(min=52.dp).padding(horizontal=8.dp),verticalAlignment=Alignment.CenterVertically){
      if(onBack!=null)IconButton(onBack){Icon(ZylodIcons.glyph("ArrowLeft"),t("ফিরে যান","Back"))}
      Text(title,Modifier.weight(1f).padding(start=8.dp),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
      IconButton({openPage(if(p!=null)"account-settings"else "help-center","")}){Icon(ZylodIcons.glyph("MoreVertical"),t("আরও বিকল্প","More options"))}
    }
 }){padding->Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(14.dp),verticalArrangement=Arrangement.spacedBy(9.dp),content=content)}
}
@Composable private fun AvatarBadge(p:OwnerProfile){
 val origin=ServerConfig.cached(LocalContext.current);val candidate=remember(p.avatarUrl,origin){publicOwnerAvatar(p.avatarUrl,origin)}
 var failed by remember(candidate){mutableStateOf(false)}
 Box(Modifier.size(52.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer),contentAlignment=Alignment.Center){
  if(candidate!=null&&!failed)AsyncImage(model=candidate,contentDescription=zText("আপনার প্রকাশ্য প্রোফাইল ছবি","Your public profile photo"),contentScale=ContentScale.Crop,modifier=Modifier.fillMaxSize(),onError={failed=true})
  else Text(p.displayName()?.take(1)?:"•",fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary)
 }
}
@Composable internal fun roleLabel(role:String)=when(role){"buyer"->zText("ক্রেতা","Buyer");"supplier"->zText("সরবরাহকারী","Supplier");"driver"->zText("চালক","Driver");"admin"->zText("প্রশাসক","Administrator");else->zText("অন্যান্য ভূমিকা","Other role")}
@Composable internal fun verifiedLabel(raw:String?,verified:Boolean)=when{raw.isNullOrBlank()->zText("দেওয়া নেই","Not provided");verified->zText("যাচাই করা","Verified");else->zText("যাচাই হয়নি","Not verified")}
@Composable internal fun ProfileFact(label:String,v:String){Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){Text(label,Modifier.weight(1f),style=MaterialTheme.typography.bodySmall);Text(v,Modifier.weight(1.25f),fontWeight=FontWeight.SemiBold)}}
@Composable internal fun ProfileCard(content:@Composable ColumnScope.()->Unit){Surface(shape=RoundedCornerShape(11.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(7.dp),content=content)}}
@Composable internal fun AccountRow(label:String,sub:String?,glyph:String,tag:String,go:()->Unit){
 Surface(onClick=go,shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag)){
 Row(Modifier.fillMaxWidth().padding(horizontal=10.dp,vertical=8.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
  Box(Modifier.size(28.dp).clip(RoundedCornerShape(8.dp)).background(MaterialTheme.colorScheme.primaryContainer),contentAlignment=Alignment.Center){Icon(ZylodIcons.glyph(glyph),null,tint=MaterialTheme.colorScheme.primary,modifier=Modifier.size(17.dp))}
  Column(Modifier.weight(1f)){Text(label,fontWeight=FontWeight.Bold);sub?.let{Text(it,style=MaterialTheme.typography.bodySmall)}}
  Icon(ZylodIcons.glyph("ChevronRight"),null,modifier=Modifier.size(16.dp))
 }}
}
@Composable private fun QuickTile(label:String,value:String,modifier:Modifier,tag:String,go:()->Unit){Surface(onClick=go,shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=modifier.heightIn(min=54.dp).testTag(tag)){Column(Modifier.padding(10.dp)){Text(label,style=MaterialTheme.typography.bodySmall);Text(value,fontWeight=FontWeight.Bold)}}}
@Composable internal fun AccountRoute(id:String,openPage:(String,String)->Unit){
 val t=LocalZylodLanguage.current::choose
 val n=when(id){
 "profile-photo"->t("প্রোফাইল ছবি","Profile photo");"edit-profile"->t("ব্যক্তিগত তথ্য","Personal details");"business-profile"->t("ব্যবসার প্রোফাইল","Business profile");"account-settings"->t("সেটিংস","Settings");"account-verification-badge"->t("যাচাইয়ের অবস্থা","Verification status")
 "buyer-orders"->t("অর্ডার","Orders");"my-wallet"->t("ওয়ালেট","Wallet");"address-book"->t("ঠিকানা","Addresses");"wishlist"->t("পছন্দের পণ্য","Saved products");"seller-dashboard"->t("বিক্রেতা কেন্দ্র","Seller centre");"admin-dashboard"->t("প্রশাসন কেন্দ্র","Administration")
 "notification-preferences"->t("নোটিফিকেশন","Notifications");"privacy-settings"->t("গোপনীয়তা","Privacy");"language-settings"->t("ভাষা","Language");"theme-settings"->t("থিম","Theme");"linked-accounts"->t("সংযুক্ত অ্যাকাউন্ট","Linked accounts")
 "two-factor-auth"->t("দুই ধাপের যাচাই","Two-step verification");"forgot-password"->t("পাসওয়ার্ড পুনরুদ্ধার","Password recovery");"delete-account"->t("অ্যাকাউন্ট মুছুন","Delete account");else->t("সহায়তা","Help")}
 val glyph=when(id){"edit-profile","business-profile"->"User";"my-wallet"->"Wallet";"account-settings"->"Settings";"address-book"->"MapPin";"two-factor-auth","account-verification-badge","privacy-settings"->"Shield";"notification-preferences"->"Bell";"wishlist"->"Heart";else->"Circle"}
 AccountRow(n,null,glyph,"owner-route-"+id){openPage(id,"")}
}

@Composable internal fun supplierReviewLabel(raw:String?)=when(raw){"approved"->zText("অনুমোদিত","Approved");"pending"->zText("অপেক্ষমাণ","Pending");"under_review"->zText("পর্যালোচনাধীন","Under review");"rejected"->zText("প্রত্যাখ্যাত","Rejected");else->zText("নিশ্চিত নয়","Unconfirmed")}
