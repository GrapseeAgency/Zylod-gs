package com.zylod.wholesale.ui.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zylod.wholesale.ui.home.ZylodMark
import com.zylod.wholesale.ui.icons.Icon

/** Auth screens use the reference's common form, top bar and fixed bottom
 * action. Root owns platform insets. The form scrolls above the IME, and
 * minimum targets expand with the user's text scale rather than clipping. */
@Composable
internal fun AuthReferenceFrame(
    title:String,onBack:(()->Unit)?,action:String,onAction:()->Unit,
    modifier:Modifier=Modifier,enabled:Boolean=true,busy:Boolean=false,
    onMore:(()->Unit)?=null,snackbar:SnackbarHostState?=null,
    pageFooter:(@Composable ()->Unit)?=null,
    content:@Composable ColumnScope.()->Unit,
){
    Scaffold(
        modifier=modifier.imePadding(),
        containerColor=MaterialTheme.colorScheme.background,
        contentWindowInsets=WindowInsets(0,0,0,0),
        snackbarHost={snackbar?.let {SnackbarHost(it)}},
        topBar={
            Column(Modifier.background(MaterialTheme.colorScheme.background)){
                Row(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(horizontal=4.dp),verticalAlignment=Alignment.CenterVertically){
                    if(onBack!=null) IconButton(onClick=onBack,modifier=Modifier.size(48.dp)){Icon(Icons.AutoMirrored.Outlined.ArrowBack,"ফিরে যান")}
                    else Spacer(Modifier.width(12.dp))
                    Text(title,Modifier.weight(1f).padding(vertical=8.dp),fontSize=17.sp,fontWeight=FontWeight.Bold)
                    if(onMore!=null)IconButton(onClick=onMore,modifier=Modifier.size(48.dp).testTag("reference-more")){Icon(Icons.Outlined.MoreVert,"অন্য বিকল্প ও সহায়তা")}
                    else Spacer(Modifier.width(12.dp))
                }
                HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
            }
        },
        bottomBar={
            if(pageFooter!=null)pageFooter() else Surface(color=MaterialTheme.colorScheme.surface){
                Column{
                    HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
                    Button(onClick=onAction,enabled=enabled&&!busy,shape=RoundedCornerShape(12.dp),
                        modifier=Modifier.padding(horizontal=14.dp,vertical=9.dp).fillMaxWidth().heightIn(min=48.dp).testTag("auth-primary-action")){
                        if(busy){CircularProgressIndicator(Modifier.size(18.dp),strokeWidth=2.dp,color=MaterialTheme.colorScheme.onPrimary);Spacer(Modifier.width(8.dp))}
                        Text(action,fontSize=14.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.Center)
                    }
                }
            }
        },
    ){padding ->
        Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState())
            .padding(horizontal=16.dp).padding(top=20.dp,bottom=20.dp),verticalArrangement=Arrangement.spacedBy(12.dp),content=content)
    }
}

@Composable
internal fun AuthReferenceHead(title:String,summary:String){
    Column(Modifier.fillMaxWidth().padding(bottom=9.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(8.dp)){
        ZylodMark(Modifier.size(52.dp))
        Text(title,fontSize=24.sp,fontWeight=FontWeight.Black,textAlign=TextAlign.Center)
        Text(summary,fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant,textAlign=TextAlign.Center)
    }
}

@Composable
internal fun AuthReferenceField(label:String,value:String,onChange:(String)->Unit,placeholder:String,tag:String,
    enabled:Boolean=true,password:Boolean=false,keyboard:KeyboardType=KeyboardType.Text,error:String?=null){
    var reveal by remember {mutableStateOf(false)}
    Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
        Text(label,fontSize=13.sp,fontWeight=FontWeight.Bold)
        OutlinedTextField(value=value,onValueChange=onChange,placeholder={Text(placeholder)},
            enabled=enabled,singleLine=true,isError=error!=null,
            visualTransformation=if(password&&!reveal) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions=KeyboardOptions(keyboardType=if(password) KeyboardType.Password else keyboard,imeAction=ImeAction.Next),
            trailingIcon=if(password){{IconButton(onClick={reveal=!reveal},modifier=Modifier.size(48.dp)){
                Icon(if(reveal)Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,if(reveal)"পাসওয়ার্ড লুকান" else "পাসওয়ার্ড দেখুন")
            }}}else null,
            shape=RoundedCornerShape(10.dp),textStyle=MaterialTheme.typography.bodyMedium.copy(fontSize=14.sp),
            modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag),
            colors=OutlinedTextFieldDefaults.colors(unfocusedContainerColor=MaterialTheme.colorScheme.surface,
                focusedContainerColor=MaterialTheme.colorScheme.surface,unfocusedBorderColor=MaterialTheme.colorScheme.outlineVariant))
        error?.let{Text(it,fontSize=12.sp,color=MaterialTheme.colorScheme.error)}
    }
}

@Composable
internal fun AuthReferenceLink(text:String,onClick:()->Unit,modifier:Modifier=Modifier,enabled:Boolean=true){
    TextButton(onClick=onClick,enabled=enabled,contentPadding=PaddingValues(0.dp),modifier=modifier.heightIn(min=48.dp)){
        Text(text,fontSize=13.sp,fontWeight=FontWeight.Bold,color=if(enabled)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
internal fun AuthReferenceStatus(message:String,isError:Boolean=true){
    Surface(Modifier.fillMaxWidth(),shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),color=MaterialTheme.colorScheme.surface){
        Text(message,Modifier.padding(14.dp),fontSize=13.sp,color=if(isError)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
    }
}

/** One real six-digit editor with six visible cells. At narrow widths each
 * cell can shrink without creating six undersized touch targets. */
@Composable
internal fun AuthCodeEntry(value:String,onChange:(String)->Unit,enabled:Boolean=true,tag:String="auth-otp-code"){
    BasicTextField(value=value,onValueChange={onChange(asciiAuthDigits(it).filter { c->c in '0'..'9' }.take(6))},
        enabled=enabled,singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.NumberPassword,imeAction=ImeAction.Done),
        textStyle=MaterialTheme.typography.bodyLarge.copy(color=Color.Transparent),cursorBrush=SolidColor(Color.Transparent),
        modifier=Modifier.fillMaxWidth().heightIn(min=54.dp).testTag(tag).semantics{contentDescription="ছয় সংখ্যার যাচাইকরণ কোড"},
        decorationBox={inner->
            Box(Modifier.fillMaxWidth()){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(7.dp)){
                    repeat(6){i->
                        Box(Modifier.weight(1f).heightIn(min=54.dp)
                            .background(MaterialTheme.colorScheme.surface,RoundedCornerShape(10.dp))
                            .border(1.dp,if(i==value.length.coerceAtMost(5))MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,RoundedCornerShape(10.dp))
                            .padding(vertical=10.dp),contentAlignment=Alignment.Center){
                            Text(value.getOrNull(i)?.let{bnAuthDigits(it.toString())}?:"–",fontSize=20.sp,fontWeight=FontWeight.SemiBold)
                        }
                    }
                }
                Box(Modifier.matchParentSize(),contentAlignment=Alignment.Center){inner()}
            }
        })
}
