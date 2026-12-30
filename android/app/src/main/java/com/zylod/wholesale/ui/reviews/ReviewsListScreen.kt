package com.zylod.wholesale.ui.reviews

import android.net.Uri
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.ZylodLanguage
import java.text.SimpleDateFormat
import java.text.DateFormat
import java.util.TimeZone
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun ReviewsListScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val key=remember(query){selectedReviewProduct(query)}
    val context=LocalContext.current.applicationContext
    val vm:ProductReviewArchiveViewModel=viewModel(key="review-archive-"+pageId+"-"+key){ProductReviewArchiveViewModel(context,key)}
    val s by vm.ui.collectAsStateWithLifecycle()
    LaunchedEffect(vm){vm.refresh()}
    var selected by rememberSaveable(key){ mutableStateOf<String?>(null) }
    val current=s.rows.firstOrNull{it.id==selected}
    val l=LocalZylodLanguage.current;val t=l::choose
    if(current!=null)ReviewEvidenceSheet(current,s.origin.orEmpty(),{selected=null}){id,name->
        selected=null;openPage("report-user","userId="+Uri.encode(id)+(name?.takeIf(String::isNotBlank)?.let{"&name="+Uri.encode(it)}?:""))
    }
    Scaffold(topBar={TopAppBar(title={Text(t("পণ্যের পর্যালোচনা","Product reviews"))},navigationIcon={
        if(onBack!=null)IconButton(onClick=onBack){Icon(Icons.AutoMirrored.Outlined.ArrowBack,t("ফিরে যান","Back"))}
    })},bottomBar={
        s.product?.id?.takeIf{!s.loading && s.summary!=null}?.let{id->
            Surface(tonalElevation=1.dp){Button(onClick={openPage("write-review","productId="+Uri.encode(id))},
                modifier=Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=16.dp,vertical=8.dp).heightIn(min=48.dp).testTag("review-archive-write")){
                Text(t("পর্যালোচনা লিখুন","Write a review"))
            }}
        }
    }){pad->
        LazyColumn(Modifier.fillMaxSize().padding(pad).testTag("review-archive"),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            s.product?.let{p->item(key="product"){
                Text(p.name.orEmpty(),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            }}
            s.summary?.let{summary->item(key="aggregate"){
                val count=summary.totalReviews?:0
                OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    if(count>0)Text(l.digits(summary.avgRating.toString())+" / "+l.digits("5"),style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold)
                    Text(l.digits(count.toString())+t("টি মূল পর্যালোচনা"," root reviews"))
                    Text(t("উত্তরগুলো রেটিং হিসেবে গণনা করা হয় না।","Replies do not count as ratings."),color=MaterialTheme.colorScheme.onSurfaceVariant)
                }}
            }}
            if(key!=null)item(key="filters"){
                Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
                    Text(t("রেটিং অনুযায়ী ফিল্টার","Filter by rating"),style=MaterialTheme.typography.titleMedium)
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        listOf<Int?>(null,5,4,3,2,1).forEach{star->
                            FilterChip(selected=s.choices.stars==star,onClick={selected=null;vm.choose(s.choices.copy(stars=star))},
                                label={Text(star?.let{l.digits(it.toString())+" ★"}?:t("সব","All"))},
                                modifier=Modifier.heightIn(min=48.dp).testTag("review-stars-"+(star?:"all")))
                        }
                    }
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        FilterChip(s.choices.media,{selected=null;vm.choose(s.choices.copy(media=!s.choices.media))},label={Text(t("ছবিসহ","With media"))},modifier=Modifier.heightIn(min=48.dp))
                        FilterChip(s.choices.verified,{selected=null;vm.choose(s.choices.copy(verified=!s.choices.verified))},label={Text(t("যাচাইকৃত কেনাকাটা","Verified purchase"))},modifier=Modifier.heightIn(min=48.dp))
                    }
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        listOf("newest" to t("সর্বশেষ","Latest"),"highest" to t("বেশি রেটিং","Highest rating"),"lowest" to t("কম রেটিং","Lowest rating")).forEach{(v,n)->
                            FilterChip(s.choices.sort==v,{selected=null;vm.choose(s.choices.copy(sort=v))},label={Text(n)},modifier=Modifier.heightIn(min=48.dp))
                        }
                    }
                }
            }
            if(s.loading)item("loading"){LinearProgressIndicator(modifier=Modifier.fillMaxWidth())}
            s.failure?.let{f->item("error"){
                Text(f.label(l),color=MaterialTheme.colorScheme.onSurfaceVariant)
                if(f==ArchiveFailure.Select||f==ArchiveFailure.Missing)
                    OutlinedButton(onClick={openPage("product-list","")},modifier=Modifier.heightIn(min=48.dp)){Text(t("পণ্য বেছে নিন","Choose a product"))}
                else OutlinedButton(onClick=vm::refresh,modifier=Modifier.heightIn(min=48.dp)){Text(t("আবার চেষ্টা করুন","Retry"))}
            }}
            if(s.summary!=null){
                item("count"){Text(l.digits(s.matched.toString())+t("টি ফল"," matching reviews"),style=MaterialTheme.typography.titleMedium)}
                if(s.rows.isEmpty())item("empty"){Text(t("এই পণ্য ও ফিল্টারে কোনো পর্যালোচনা নেই।","No reviews match this product and these filters."),modifier=Modifier.testTag("review-archive-empty"))}
                items(s.rows,key={it.id!!}){r->
                    OutlinedCard(Modifier.fillMaxWidth().testTag("review-root-"+r.id)){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){
                        Text(authorName(r.author,l),fontWeight=FontWeight.Bold)
                        Text(l.digits(r.rating.toString())+" / "+l.digits("5")+" ★")
                        if(r.verifiedPurchase==true)Text(t("যাচাইকৃত কেনাকাটা","Verified purchase"),color=MaterialTheme.colorScheme.primary)
                        displayDate(r.createdAt,l)?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
                        r.comment?.takeIf(String::isNotBlank)?.let{Text(it)}
                        TextButton(onClick={selected=r.id},modifier=Modifier.heightIn(min=48.dp).testTag("review-evidence-"+r.id)){
                            Text(t("সংযুক্তি ও উত্তর","Attachments and replies")+" ("+l.digits(r.images.size.toString())+" / "+l.digits(r.replies.size.toString())+")")
                        }
                    }}
                }
                if(s.appending)item("append"){LinearProgressIndicator(modifier=Modifier.fillMaxWidth())}
                else if(s.moreFailure!=null)item("append-error"){
                    Text(s.moreFailure!!.label(l));OutlinedButton(onClick=if(s.moreFailure==ArchiveFailure.Changed)vm::refresh else vm::next,
                        modifier=Modifier.heightIn(min=48.dp)){Text(if(s.moreFailure==ArchiveFailure.Changed)t("তালিকা আবার শুরু করুন","Restart archive") else t("পরের পৃষ্ঠা আবার দেখুন","Retry next page"))}
                }
                else if(s.next!=null)item("more"){OutlinedButton(onClick=vm::next,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("review-next-page")){Text(t("পরের পর্যালোচনাগুলো","More reviews"))}}

            }
        }
    }
}
private fun authorName(a:PublicReviewWriter?,l:ZylodLanguage)=a?.displayName?.takeIf(String::isNotBlank)?:a?.companyName?.takeIf(String::isNotBlank)?:l.choose("নাম প্রকাশিত নয়","Name not published")
private fun ArchiveFailure.label(l:ZylodLanguage)=when(this){
    ArchiveFailure.Select->l.choose("পর্যালোচনা দেখতে নির্দিষ্ট একটি পণ্য বেছে নিন।","Choose a specific product to see its reviews.")
    ArchiveFailure.Missing->l.choose("এই পণ্যটি পাওয়া যাচ্ছে না।","This product is unavailable.")
    ArchiveFailure.RateLimited->l.choose("কিছুক্ষণ পরে আবার চেষ্টা করুন।","Too many requests. Try again shortly.")
    ArchiveFailure.Changed->l.choose("পর্যালোচনার অবস্থান বদলেছে। তালিকা আবার শুরু করুন।","The review position changed. Restart the archive.")
    ArchiveFailure.Unavailable->l.choose("পর্যালোচনার বর্তমান তথ্য যাচাই করা যায়নি।","The current reviews could not be verified.")
}
private fun displayDate(value:String?,l:ZylodLanguage):String?=runCatching{
    val raw=requireNotNull(value)
    val pattern=if(raw.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z")))"yyyy-MM-dd'T'HH:mm:ss.SSS'Z'" else "yyyy-MM-dd'T'HH:mm:ss'Z'"
    val parser=SimpleDateFormat(pattern,Locale.US).apply{timeZone=TimeZone.getTimeZone("UTC");isLenient=false}
    val pos=java.text.ParsePosition(0);val date=requireNotNull(parser.parse(raw,pos));require(pos.index==raw.length)
    DateFormat.getDateInstance(DateFormat.MEDIUM,Locale.forLanguageTag(if(l.code=="bn")"bn-BD" else "en")).format(date).let(l::digits)
}.getOrNull()
@OptIn(ExperimentalMaterial3Api::class)
@Composable private fun ReviewEvidenceSheet(root:NativeReviewRoot,origin:String,close:()->Unit,report:(String,String?)->Unit){
    val l=LocalZylodLanguage.current;val t=l::choose
    ModalBottomSheet(onDismissRequest=close){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=18.dp,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(t("পর্যালোচনার ছবি ও উত্তর","Review attachments and replies"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            if(root.images.isEmpty())Text(t("এই পর্যালোচনায় কোনো সংযুক্তি নেই।","This review has no attachments."))
            if(root.replies.isEmpty())Text(t("কোনো প্রকাশিত উত্তর নেই।","No reply has been published."))
            root.images.forEachIndexed{i,raw->ReviewAttachment(origin,raw,i,l)}
            root.replies.forEach{reply->OutlinedCard(Modifier.fillMaxWidth().testTag("review-reply-"+reply.id)){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(if(reply.author?.role=="supplier")t("সরবরাহকারীর উত্তর","Supplier reply") else t("উত্তর","Reply"),style=MaterialTheme.typography.labelLarge)
                Text(authorName(reply.author,l),fontWeight=FontWeight.Bold);displayDate(reply.createdAt,l)?.let{Text(it)}
                reply.comment?.takeIf(String::isNotBlank)?.let{Text(it)}
                reply.images.forEachIndexed{i,raw->ReviewAttachment(origin,raw,i,l)}
                reply.buyer?.id?.takeIf(String::isNotBlank)?.let{id->TextButton(onClick={report(id,reply.author?.displayName)},modifier=Modifier.heightIn(min=48.dp)){Text(t("এই উত্তরদাতার রিপোর্ট ফর্ম","Open report form for this reply’s author"))}}
            }}}
            root.buyer?.id?.takeIf(String::isNotBlank)?.let{id->TextButton(onClick={report(id,root.author?.displayName)},modifier=Modifier.heightIn(min=48.dp)){Text(t("এই লেখকের রিপোর্ট ফর্ম","Open report form for this review’s author"))}}
            Button(onClick=close,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t("ফিরে যান","Back"))}
        }
    }
}
@Composable private fun ReviewAttachment(origin:String,raw:String,index:Int,l:ZylodLanguage){
    val src=remember(origin,raw){storedReviewImage(origin,raw)}
    var failed by remember(src){mutableStateOf(false)}
    val label=l.choose("সংযুক্তি ","Attachment ")+l.digits((index+1).toString())
    if(src==null || failed)Text(label+l.choose(": ছবিটি দেখা যাচ্ছে না।",": image unavailable."))
    else AsyncImage(model=src,contentDescription=label,onError={failed=true},contentScale=ContentScale.Fit,
        modifier=Modifier.fillMaxWidth().heightIn(min=90.dp,max=320.dp))
}
