package com.zylod.wholesale.ui.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.GppBad
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.session.PendingNativeAuth
import com.zylod.wholesale.ui.icons.Icon

/** Only the actual login rejection can populate suspension evidence.
 * Arguments remain for existing route ownership but never assert status. */
@Composable
fun AccountSuspendedScreen(email:String,reason:String,reference:String,suspendedAt:String,onSignOut:()->Unit,onSupport:(()->Unit)?=null) {
    val proof=remember{PendingNativeAuth.currentSuspension()}
    var details by remember{mutableStateOf(false)}
    val close={PendingNativeAuth.clearSuspension();PendingNativeAuth.clearChallenge();if(proof!=null)SessionManager.clear();onSignOut()}
    AuthReferenceFrame(title="অ্যাকাউন্ট স্থগিত",onBack=close,action=if(onSupport!=null)"সহায়তা নিন" else "লগইনে ফিরুন",onAction=onSupport?:close,
        modifier=Modifier.testTag("design-009-account-status"),onMore=if(proof!=null){{details=true}}else null){
        Column(Modifier.fillMaxWidth().padding(top=18.dp,bottom=10.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(12.dp)){
            Surface(shape=RoundedCornerShape(22.dp),color=MaterialTheme.colorScheme.errorContainer){
                Icon(Icons.Outlined.GppBad,null,Modifier.padding(24.dp).size(32.dp),tint=MaterialTheme.colorScheme.error)
            }
            Text(if(proof!=null)"এই অ্যাকাউন্টে আপাতত প্রবেশ করা যাচ্ছে না" else "অ্যাকাউন্টের বর্তমান অবস্থা যাচাই করা যায়নি",fontSize=20.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.Center)
        }
        OutlinedCard(Modifier.fillMaxWidth()){
            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                StatusRow("অ্যাকাউন্টের অবস্থা",when(proof?.status){"suspended"->"স্থগিত";"banned"->"নিষিদ্ধ";else->"নিশ্চিত তথ্য নেই"})
                HorizontalDivider()
                StatusRow("পরবর্তী পদক্ষেপ","সহায়তা দলে যোগাযোগ করুন")
                if(proof!=null){
                    HorizontalDivider()
                    StatusRow("সার্ভারের রেফারেন্স",proof.details.reference?.takeIf(String::isNotBlank)?:"তথ্য নেই")
                }
            }
        }
        if(proof!=null)AuthReferenceLink("স্থগিত হওয়ার তথ্য",{details=true})
        AuthReferenceLink("লগইনে ফিরে যান",close)
    }
    if(details&&proof!=null){
        AlertDialog(onDismissRequest={details=false},title={Text("স্থগিত হওয়ার তথ্য")},text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("রেফারেন্স: "+(proof.details.reference?.takeIf(String::isNotBlank)?:"তথ্য নেই"))
            Text("কারণ: "+(proof.details.reason?.takeIf(String::isNotBlank)?:"প্রকাশযোগ্য তথ্য নেই"))
            proof.details.suspendedAt?.let{Text("সার্ভারের সময়: "+it)}
            Text("পুনর্বিবেচনার জন্য সহায়তা দলে আবেদন করুন।")
        }},confirmButton={TextButton(onClick={details=false;if(onSupport!=null)onSupport()}){Text(if(onSupport!=null)"সহায়তা নিন" else "ফিরে যান")}},dismissButton={TextButton(onClick={details=false}){Text("ফিরে যান")}})
    }
}
@Composable private fun StatusRow(label:String,value:String){
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.Top){
        Text(label,Modifier.weight(1f),fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value,Modifier.weight(1f),fontSize=13.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.End)
    }
}
