package com.zylod.wholesale.ui.profile

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.auth.dhakaPolicyDate
import com.zylod.wholesale.ui.theme.LocalZylodLanguage

@Composable internal fun OwnerAccountScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val lang=LocalZylodLanguage.current;val t=lang::choose
 var section by rememberSaveable(query){mutableStateOf(when(query.trim().removePrefix("?")){"view=session"->"session";"view=security"->"security";else->"main"})}
 val vm:ProfileViewModel=viewModel(key="owner-settings-091"){ProfileViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 val session=section=="session"||section=="logout";ObserveOwnerProfile(vm,session)
 val p=s.profile?.takeIf{vm.active()};var reviewed by remember{mutableStateOf<String?>(null)}
 var sessionParent by rememberSaveable(query){mutableStateOf("main")}
 fun back(){when(section){"logout"->{reviewed=null;section="session"};"session"->section=sessionParent;"security"->section="main";else->onBack?.invoke()}}
 BackHandler(section!="main"){back()}
 AuthReferenceFrame(t("অ্যাকাউন্ট সেটিংস","Account settings"),{back()},when{section=="logout"->t("এই সেশন থেকে লগআউট","Sign out this session");section=="main"->t("প্রোফাইল দেখুন","View profile");else->t("ফিরে যান","Back")},{
   when{section=="logout"&&p!=null&&reviewed==p.id->vm.logout(p.id);section=="main"->openPage("profile","");else->back()}
 },enabled=!s.busy&&(section!="logout"||p!=null&&reviewed==p.id)){
  when{
   s.busy->LinearProgressIndicator(Modifier.fillMaxWidth())
   s.guest||s.error==401->{Text(if(s.logoutReceipt)t("এই সার্ভার সেশন বন্ধ হয়েছে।","This server session is signed out.")else t("সেটিংস দেখতে লগইন করুন।","Sign in to view account settings."),Modifier.testTag("owner-settings-guest"))
       AccountRow(t("লগইন","Sign in"),null,"LogIn","owner-settings-login"){openPage("login","")}}
   p==null->{Text(t("বর্তমান অ্যাকাউন্ট যাচাই করা যায়নি।","Could not verify the current account."));AccountRow(t("আবার চেষ্টা","Retry"),null,"RefreshCw","owner-settings-retry"){vm.load(session)}}
   section=="logout"->{
     Text(t("এই সেশন বন্ধ করবেন?","Sign out this session?"),fontWeight=FontWeight.Bold)
     Text(p.displayName()?:roleLabel(p.userType))
     Text(t("শুধু এই লগইন সেশন বন্ধ হবে। অন্য ডিভাইসের সেশন বন্ধ করা হবে না।","Only this login session will be signed out, not sessions on other devices."))
     if(s.logoutError){Text(t("সার্ভারের লগআউট নিশ্চিত করা যায়নি। আবার চেষ্টা করুন অথবা শুধু এই ডিভাইস থেকে সাইন আউট করুন।","Server sign-out could not be confirmed. Retry, or sign out locally on this device only."))
        AccountRow(t("শুধু ডিভাইস থেকে সাইন আউট","Sign out locally only"),t("সার্ভারের সেশন বন্ধ হয়েছে বলে ধরা হবে না।","The server session will not be reported closed."),"LogOut","owner-local-logout"){if(reviewed==p.id)vm.localLogout(p.id)}}
     AccountRow(t("বাতিল","Cancel"),null,"X","owner-logout-cancel"){back()}
   }
   section=="session"->{
     Text(t("সেশন ব্যবস্থাপনা","Session management"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
     ProfileCard{Text(t("বর্তমান সেশন","Current session"),fontWeight=FontWeight.Bold);Text(p.displayName()?:roleLabel(p.userType))
       if(s.sessionError)Text(t("সেশনের মেয়াদ পড়া যায়নি।","Session expiry could not be read."))else s.session?.expiresAt?.let{Text(t("মেয়াদ: ","Expires: ")+lang.digits(dhakaPolicyDate(it,true,lang.code!="en")))}
     }
     ProfileCard{Text(t("অন্য ডিভাইস","Other devices"),fontWeight=FontWeight.Bold);Text(t("অন্য সক্রিয় সেশনের তালিকা বা সেগুলো বন্ধ করার অনুমোদিত ব্যবস্থা নেই।","Other active sessions cannot be listed or revoked here."))}
     AccountRow(t("এই সেশন থেকে লগআউট","Sign out this session"),t("আগে পর্যালোচনা করুন","Review first"),"LogOut","owner-review-logout"){reviewed=p.id;section="logout"}
   }
   section=="security"->{
     Text(t("অ্যাকাউন্ট নিরাপত্তা","Account security"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
     AccountRoute("forgot-password",openPage);AccountRoute("two-factor-auth",openPage);AccountRoute("linked-accounts",openPage)
     AccountRow(t("সেশন ব্যবস্থাপনা","Session management"),null,"Shield","owner-sessions"){sessionParent=section;section="session"}
   }
   else->{
     Text(t("অ্যাকাউন্ট ও নিরাপত্তা পরিচালনা","Manage your account and security"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
     for(id in listOf("edit-profile","notification-preferences","privacy-settings","language-settings","theme-settings","linked-accounts","two-factor-auth"))AccountRoute(id,openPage)
     AccountRow(t("অ্যাকাউন্ট নিরাপত্তা","Account security"),null,"Shield","owner-security"){section="security"}
     AccountRow(t("সেশন ব্যবস্থাপনা","Session management"),null,"Shield","owner-sessions"){sessionParent=section;section="session"}
     AccountRoute("delete-account",openPage)
   }
  }
 }
}
