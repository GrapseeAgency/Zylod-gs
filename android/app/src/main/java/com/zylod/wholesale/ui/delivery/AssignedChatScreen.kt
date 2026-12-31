package com.zylod.wholesale.ui.delivery

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.finance.*

@Composable internal fun AssignedChatScreen(r:ShipmentRoute,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val t=l::t
 val vm:AssignedChatViewModel=viewModel(key="private-assignment-chat:"+r.query()){AssignedChatViewModel(ctx)}
 val st by vm.state.collectAsStateWithLifecycle()
 var panel by remember(r){mutableStateOf("")};var draft by remember(r){mutableStateOf("")};var reviewed by remember(r){mutableStateOf<MessageCommand?>(null)}
 DisposableEffect(vm,r){
   val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
   val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){draft="";reviewed=null;panel="";vm.load(r)}}
   cfg.registerOnSharedPreferenceChangeListener(listener);sec.registerOnSharedPreferenceChangeListener(listener);vm.load(r)
   onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);sec.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val current=vm.active(r);val room=st.room?.takeIf{current};val file=st.filed?.takeIf{current};val pending=st.pending?.takeIf{current};val history=st.history?.takeIf{current}
 LaunchedEffect(file?.id){if(file!=null){draft="";reviewed=null;panel=""}}
 val back:()->Unit={if(reviewed!=null)reviewed=null else if(panel.isNotBlank())panel="" else if(history!=null||file!=null){draft="";vm.room(r)}else onBack?.invoke()}
 BackHandler(reviewed!=null||panel.isNotBlank()||history!=null||file!=null){back()}
 val title=when(panel){"info"->t("ডেলিভারি চ্যাটের তথ্য","Conversation information");"attach"->t("বার্তার সংযুক্তি","Message attachments");else->t("ডেলিভারি চ্যাট","Delivery chat")}
 Scaffold(containerColor=Color(0xfffbfaf9),contentColor=Color(0xff211911),topBar={StatementHeader(title,l,back)},bottomBar={
  if(current&&room?.capabilities?.canSend==true&&panel.isEmpty()&&reviewed==null&&!st.busy&&st.error==null){
    Surface(shadowElevation=2.dp){Row(Modifier.fillMaxWidth().navigationBarsPadding().imePadding().padding(8.dp),verticalAlignment=Alignment.CenterVertically){
     OutlinedTextField(draft,{if(it.length<=1600)draft=it},Modifier.weight(1f).testTag("chat-input"),label={Text(t("বার্তা","Message"))},maxLines=4)
     TextButton({reviewed=room.command(draft)},enabled=room.command(draft)!=null,modifier=Modifier.heightIn(min=48.dp).testTag("chat-review")){Text(t("পাঠান","Send"))}
    }}
  }
 }){pad->key(panel,history!=null,file?.id,room?.assignmentId,reviewed!=null){LazyColumn(Modifier.fillMaxSize().padding(pad).padding(horizontal=13.dp),verticalArrangement=Arrangement.spacedBy(9.dp),contentPadding=PaddingValues(vertical=12.dp)){
   when{
   pending!=null->item{
      StatementNotice(t("পাঠানোর ফল এখনও নিশ্চিত নয়। অন্য চালককে নতুন বার্তা পাঠাবেন না।","The result is unconfirmed. Do not send a new message to another driver."))
      if(st.retryOriginal)StatementNotice(t("মূল বার্তা এখনও নথিভুক্ত নেই। একই চালককে একই লেখাটি একই রেফারেন্সে আবার পাঠাতে পারেন।","No original has been recorded yet. You can explicitly retry the identical message for the original assignment."))
      ChatRow(t("মূল বার্তা খুঁজুন","Read original message"),"chat-recover",!st.busy){vm.recover(r)}
      if(st.retryOriginal)ChatRow(t("একই বার্তা আবার পাঠান","Retry exactly this message"),"chat-same-retry",!st.busy){vm.resendOriginal(r)}
   }
   st.busy->item{LinearProgressIndicator(Modifier.fillMaxWidth())}
   st.error!=null->item{
      if(st.reason=="changed")StatementNotice(t("চালকের দায়িত্ব বদলেছে। নতুন চালককে খসড়া পাঠানো হয়নি।","The assignment changed. Your draft was not forwarded."))
      StatementProblem(st.error!!,l,{reviewed=null;vm.load(r)}){openPage("login","")}
   }
   !current->item{StatementNotice(t("বর্তমান অংশগ্রহণকারীর অনুমতি যাচাই করা যায়নি।","The participant session could not be verified."))}
   file!=null->item{Text(t("বার্তা নথিভুক্ত হয়েছে","Message recorded"),Modifier.testTag("chat-recorded"),fontSize=20.sp,fontWeight=FontWeight.Bold)
      Bubble(file,true);StatementNotice(t("সার্ভার বার্তা রেখেছে। প্রাপক দেখেছেন বা বার্তা পৌঁছেছে এমন প্রমাণ নেই।","The server recorded the message. Delivery and read status are not known."))
      ChatRow(t("চ্যাটে ফিরে যান","Return to conversation"),"chat-return"){vm.room(r)}}
   history!=null->{
       item{Text(t("চালানের কথোপকথন","Shipment conversations"),fontSize=20.sp,fontWeight=FontWeight.Bold)
          if(history.items.isEmpty())StatementNotice(t("আগের কথোপকথন নেই।","No conversations recorded."))}
       items(history.items,key={it.conversationId}){row->ChatRow(row.assignmentId+" · "+(l.orderDate(row.startedAt)?:""),"chat-thread-"+row.assignmentId){draft="";vm.room(r,row.assignmentId)}}
       if(history.nextCursor!=null)item{ChatRow(t("আরও কথোপকথন","More conversations"),"chat-history-more"){vm.history(r,true)}}
   }
   room!=null->when{
     reviewed!=null->item{val cmd=reviewed!!
       Text(t("পাঠানোর আগে দেখুন","Review before sending"),fontSize=19.sp,fontWeight=FontWeight.Bold)
       StatementSection{StatementFact(t("চালান","Shipment"),room.subOrderId);StatementFact(t("চালকের দায়িত্ব","Driver assignment"),cmd.expectedAssignmentId);Text(cmd.text,Modifier.padding(12.dp))}
       ChatRow(t("এই চালককে পাঠান","Send to this assignment"),"chat-submit",room.command(draft)==cmd){reviewed=null;vm.send(r,draft)}
       ChatRow(t("লেখা সংশোধন","Edit message"),"chat-edit"){reviewed=null}}
     panel=="attach"->item{
       StatementSection{listOf(t("ক্যামেরা","Camera"),t("গ্যালারি","Gallery"),t("ফাইল","File")).forEach{StatementFact(it,t("সংযুক্তি অনুপলব্ধ","Attachments unavailable"))}}
       StatementNotice(t("ডেলিভারি চ্যাটে কোনো ক্যামেরা, গ্যালারি বা ফাইল পাঠানোর অনুমোদিত ব্যবস্থা নেই। অন্য প্রমাণও এখানে আপলোড করা হয় না।","No camera, gallery, or file attachment service is enabled for this conversation. Delivery evidence is separate."))
       ChatRow(t("চ্যাটে ফিরুন","Return to chat"),"chat-back"){panel=""}}
     panel=="info"->item{
       StatementSection{StatementFact(t("নির্বাচিত চালান","Selected shipment"),room.subOrderId);StatementFact(t("দায়িত্ব","Assignment"),room.assignmentId?:t("নেই","None"))
         StatementFact(t("কথোপকথন","Conversation"),room.conversationId?:t("বার্তা না পাঠানো পর্যন্ত তৈরি হয়নি","Not created until a message is filed"))
         StatementFact(t("আপনার ভূমিকা","Your role"),if(room.viewerRole=="driver")t("ডেলিভারি পার্টনার","Delivery partner")else t("ক্রেতা","Buyer"))}
       StatementNotice(t("ফোন, ব্যক্তিগত ঠিকানা ও অবস্থান এই চ্যাটে দেখানো হয় না।","Phone numbers, private addresses and GPS are not displayed here."))
       ChatRow(t("সাহায্যের টিকিট","Separate support ticket"),"chat-support"){openPage("create-ticket","")}}
     else->{
       item{Text(if(room.viewerRole=="buyer")t("ডেলিভারি পার্টনার","Delivery partner")else t("ক্রেতা","Buyer"),fontSize=19.sp,fontWeight=FontWeight.Bold)
         if(!room.capabilities.canSend)StatementNotice(when(room.capabilities.reason){"assignment_closed","shipment_closed"->t("কথোপকথন বন্ধ। আগের বার্তা শুধু পড়তে পারবেন।","Conversation closed. Historical messages are read-only.")
            else->t("এই চালানে একক সক্রিয় চালকের দায়িত্ব নিশ্চিত নয়। বার্তা পাঠানো যাবে না।","No unique active assignment is confirmed. Sending is unavailable.")})}
       if(room.messages.isEmpty())item{StatementNotice(t("এখনও কোনো বার্তা নেই।","No messages have been recorded."))}
       if(room.nextCursor!=null)item{ChatRow(t("আগের বার্তা","Earlier messages"),"chat-more"){vm.room(r,more=true)}}
       items(room.messages.asReversed(),key={it.id}){message->Bubble(message,message.senderRole==room.viewerRole)}
       item{ChatRow(t("চ্যাটের তথ্য","Conversation information"),"shipment-room"){panel="info"}
          ChatRow(t("বার্তার সংযুক্তি","Message attachments"),"shipment-attachment"){panel="attach"}
          ChatRow(t("চালানের আগের কথোপকথন","Shipment conversation history"),"chat-history"){vm.history(r)}
          ChatRow(t("নতুন বার্তা দেখুন","Refresh messages"),"chat-refresh"){vm.room(r,room.assignmentId)}
          if(room.viewerRole=="buyer")ChatRow(t("অর্ডার ট্র্যাক","Track shipment"),"chat-tracking"){openPage("shipping-tracker",r.query())}}
     }
   }
   }
 }}}}
@Composable private fun ChatRow(name:String,tag:String,enabled:Boolean=true,click:()->Unit){OutlinedButton(click,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag),enabled=enabled){Text(name)}}
@Composable private fun Bubble(m:ShipmentMessage,mine:Boolean){
 val l=statementLabels();val t=l::t
 Box(Modifier.fillMaxWidth(),contentAlignment=if(mine)Alignment.CenterEnd else Alignment.CenterStart){
  Surface(modifier=Modifier.widthIn(max=300.dp),shape=RoundedCornerShape(16.dp),color=if(mine)Color(0xffffe7e7)else Color.White){
   Column(Modifier.padding(12.dp)){Text(if(mine)t("আপনি","You")else if(m.senderRole=="buyer")t("ক্রেতা","Buyer")else t("ডেলিভারি পার্টনার","Delivery partner"),fontSize=12.sp,fontWeight=FontWeight.Bold)
    Text(m.text);Text(l.orderDate(m.sentAt)?:t("সময় অনিশ্চিত","Time unconfirmed"),fontSize=12.sp,color=Color.DarkGray)}
  }
 }
}
