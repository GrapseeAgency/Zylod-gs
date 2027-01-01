package com.zylod.wholesale.ui.seller

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ui.suppliercore.*
import com.zylod.wholesale.ui.theme.ZylodLanguage
import kotlinx.serialization.json.*

@Composable internal fun MediaEditor(s:ListingUi,vm:ApprovedListingViewModel,l:ZylodLanguage,pick:()->Unit){
 val t=l::choose;val d=s.draft;val chosen=s.selected;val base=ServerConfig.cached(LocalContext.current)?.trimEnd('/')
 if(chosen!=null){
    if(chosen.mime in imageAssetTypes)AsyncImage(chosen.file,t("নির্বাচিত স্থানীয় ছবি","Selected local photo"),Modifier.fillMaxWidth().heightIn(min=100.dp,max=240.dp),contentScale=ContentScale.Fit)
    Line(t("নির্বাচিত ফাইল","Selected file"),chosen.mime+" · "+l.digits(chosen.size.toString())+t(" বাইট"," bytes"),"author-media-selected")
    Text(t("এখনও আপলোড হয়নি। নিশ্চিত করলে প্রকাশ্য ফাইলের ঠিকানা তৈরি হবে। পণ্যে যোগ করা আলাদা ধাপ।","Not uploaded yet. Confirmation creates a public asset; attaching it to a listing is separate."))
    if(chosen.mime in videoAssetTypes)Text(t("ভিডিওর মূল মেটাডেটাও প্রকাশ্য হতে পারে।","Video metadata may also become public."))else Text(t("ছবির মেটাডেটা পরিষ্কার করা হয়।","The server removes image metadata."))
    Link(t("আপলোড না করে বাদ দিন","Discard without uploading"),"author-media-cancel",vm::cancelPick);return
 }
 val images=d.media.filter{it.type=="image"};val cover=images.firstOrNull()
 if(cover!=null&&base!=null)AsyncImage(base+cover.url,t("খসড়ার প্রধান ছবি","Draft cover image"),Modifier.fillMaxWidth().height(165.dp),contentScale=ContentScale.Fit)
 else Text(t("কোনো প্রধান ছবি যুক্ত নেই।","No cover photo attached."),Modifier.testTag("author-cover-empty"))
 Line(t("ছবি","Images"),l.digits(images.size.toString()));Line(t("ভিডিও","Videos"),l.digits(d.media.count{it.type=="video"}.toString()))
 d.media.forEachIndexed{i,a->OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp)){
    Text(when{a==cover->t("প্রধান ছবি","Cover photo");a.type=="image"->t("ছবি","Photo");else->t("ভিডিও","Video")});Text(a.assetId,style=MaterialTheme.typography.bodySmall)
    if(a.type=="image"&&a!=cover)TextButton({vm.change(d.copy(media=listOf(a)+d.media.filterIndexed{j,_->j!=i}))}){Text(t("প্রধান ছবি করুন","Make cover"))}
    if(i>0)TextButton({vm.change(d.copy(media=d.media.up(i)))}){Text(t("এক ধাপ আগে","Move up"))}
    TextButton({vm.change(d.copy(media=d.media.filterIndexed{j,_->j!=i}))}){Text(t("শুধু খসড়া থেকে সরান","Detach from draft only"))}
 }}}
 Link(t("ছবি বা ভিডিও বাছুন","Choose a photo or video"),"author-pick",pick)
 Text(t("ছবি সর্বোচ্চ ৫ মিবি; ভিডিও ৫০ মিবি। অনুমোদিত বিক্রেতার আপলোড করা ফাইলের ঠিকানা প্রকাশ্য হতে পারে।","Images up to 5 MiB; videos up to 50 MiB. An approved seller's uploaded asset can be publicly accessible."),style=MaterialTheme.typography.bodySmall)
}
@Composable internal fun OptionEditor(d:ListingDraft,change:(ListingDraft)->Unit,l:ZylodLanguage){
 val t=l::choose
 if(d.variants.isEmpty())Text(t("ভিন্ন রং, মাপ বা SKU থাকলে আলাদা বিকল্প যোগ করুন।","Add an option for each separate colour, size or SKU."))
 d.variants.forEachIndexed{i,v->Column(verticalArrangement=Arrangement.spacedBy(7.dp)){
    val prefix="opt-"+i+"-";fun put(x:SupplierFormsVariantRow)=change(d.copy(variants=d.variants.repl(i,x)))
    Text(t("বিকল্প ","Option ")+l.digits((i+1).toString()),style=MaterialTheme.typography.titleMedium)
    Input(t("ধরন (যেমন রং)","Option type (e.g. colour)"),v.variantName,prefix+"name",{put(v.copy(variantName=it))})
    Input(t("মান (যেমন লাল)","Value (e.g. red)"),v.variantValue,prefix+"value",{put(v.copy(variantValue=it))})
    Input(t("বিকল্পের SKU","Option SKU"),v.sku,prefix+"sku",{put(v.copy(sku=it))})
    Input(t("মজুত পরিমাণ","Option stock"),v.stockQuantity,prefix+"stock",{put(v.copy(stockQuantity=it))},true)
    Input(t("আলাদা মূল্য (৳, ঐচ্ছিক)","Override price (BDT, optional)"),v.priceOverride,prefix+"price",{put(v.copy(priceOverride=it))},true)
    TextButton({change(d.copy(variants=d.variants.filterIndexed{j,_->j!=i}))}){Text(t("খসড়া থেকে বিকল্প সরান","Remove this draft option"))};HorizontalDivider()
 }}
 Link(t("বিকল্প যোগ করুন","Add an option"),"author-add-option"){change(d.copy(variants=d.variants+SupplierFormsVariantRow()))}
}
@Composable internal fun TierEditor(d:ListingDraft,change:(ListingDraft)->Unit,l:ZylodLanguage){
 val t=l::choose;val f=d.form
 Input(t("সাধারণ মূল্য (৳)","Base price (BDT)"),f.basePrice,"tier-base",{change(d.copy(form=f.copy(basePrice=it)))},true)
 d.tiers.forEachIndexed{i,v->Column(verticalArrangement=Arrangement.spacedBy(7.dp)){
    val prefix="tier-"+i+"-";fun put(x:SupplierFormsTierRow)=change(d.copy(tiers=d.tiers.repl(i,x)))
    Text(t("স্তর ","Tier ")+l.digits((i+1).toString()),style=MaterialTheme.typography.titleMedium)
    Input(t("সর্বনিম্ন","From quantity"),v.minQty,prefix+"min",{put(v.copy(minQty=it))},true)
    Input(t("সর্বোচ্চ (শেষ স্তরে ফাঁকা রাখা যায়)","Through quantity (last tier may be open)"),v.maxQty,prefix+"max",{put(v.copy(maxQty=it))},true)
    Input(t("প্রতি প্যাক বা এককের মূল্য (৳)","Price per pack or unit (BDT)"),v.pricePerUnit,prefix+"price",{put(v.copy(pricePerUnit=it))},true)
    TextButton({change(d.copy(tiers=d.tiers.filterIndexed{j,_->j!=i}))}){Text(t("খসড়ার এই স্তর সরান","Remove draft tier"))};HorizontalDivider()
 }}
 Link(t("মূল্যের স্তর যোগ করুন","Add a price tier"),"author-add-tier"){change(d.copy(tiers=d.tiers+SupplierFormsTierRow()))}
 Text(t("একই পরিমাণ দুই স্তরে রাখা যাবে না। মূল্য সাধারণ মূল্যের বেশি হতে পারবে না।","Ranges cannot overlap. Tier prices cannot exceed the base price."),style=MaterialTheme.typography.bodySmall)
}
@Composable internal fun SpecEditor(d:ListingDraft,change:(ListingDraft)->Unit,l:ZylodLanguage){
 val t=l::choose;val f=d.form;fun form(v:SupplierFormsFormFields)=change(d.copy(form=v))
 d.specifications.forEachIndexed{i,v->Column(verticalArrangement=Arrangement.spacedBy(7.dp)){
    fun put(x:AuthorSpec)=change(d.copy(specifications=d.specifications.repl(i,x)))
    Input(t("বৈশিষ্ট্যের নাম","Specification name"),v.specName,"spec-"+i+"-name",{put(v.copy(specName=it))})
    Input(t("বৈশিষ্ট্যের মান","Specification value"),v.specValue,"spec-"+i+"-value",{put(v.copy(specValue=it))})
    if(i>0)TextButton({change(d.copy(specifications=d.specifications.up(i)))}){Text(t("এক ধাপ আগে","Move up"))}
    TextButton({change(d.copy(specifications=d.specifications.filterIndexed{j,_->j!=i}))}){Text(t("বৈশিষ্ট্য সরান","Remove specification"))};HorizontalDivider()
 }}
 if(d.specifications.size<48)Link(t("বৈশিষ্ট্য যোগ করুন","Add a specification"),"author-add-spec"){change(d.copy(specifications=d.specifications+AuthorSpec()))}
 Input(t("ন্যূনতম অর্ডার","Minimum order"),f.moq,"spec-moq",{form(f.copy(moq=it))},true)
 Input(t("সর্বোচ্চ অর্ডার (ঐচ্ছিক)","Maximum order (optional)"),f.maxOrderQty,"max",{form(f.copy(maxOrderQty=it))},true)
 if(!supplierListingHasVariants(d.variants))Input(t("মজুত পরিমাণ","Stock quantity"),f.stockQuantity,"spec-stock",{form(f.copy(stockQuantity=it))},true)
 Input(t("কম স্টকের সতর্কতা (ঐচ্ছিক)","Low-stock threshold (optional)"),f.stockAlertThreshold,"alert",{form(f.copy(stockAlertThreshold=it))},true)
 OutlinedTextField(f.description,{form(f.copy(description=it))},label={Text(t("পণ্যের বিবরণ","Description"))},minLines=2,modifier=Modifier.fillMaxWidth().testTag("author-spec-desc"))
 TextButton({form(f.copy(isCustomizable=!f.isCustomizable))},Modifier.fillMaxWidth().testTag("author-customizable")){Text(if(f.isCustomizable)t("কাস্টম অর্ডার: হ্যাঁ","Customizable: yes")else t("কাস্টম অর্ডার: না","Customizable: no"))}
 Text(t("বৈশিষ্ট্য বিক্রেতার ঘোষণা। বাজারে প্রকাশের আগে আলাদা পর্যালোচনা হয়।","Specifications are seller-declared. Marketplace review is separate from this filing."))
}
@Composable internal fun ReadTerms(p:JsonObject,l:ZylodLanguage){
 val t=l::choose
 fun valOf(o:JsonObject,k:String)=o[k]?.jsonPrimitive?.contentOrNull
 fun value(k:String)=valOf(p,k)
 fun rows(k:String)=(p[k] as? JsonArray).orEmpty().map{it.jsonObject}
 val fields=listOf("name" to t("নাম","Name"),"description" to t("বিবরণ","Description"),"brand" to t("ব্র্যান্ড","Brand"),"sku" to "SKU","unit" to t("একক","Unit"),"bundleSize" to t("প্রতি প্যাকে একক","Units per pack"),"weightKg" to t("ওজন (কেজি)","Weight (kg)"),"moq" to t("সর্বনিম্ন ক্রয়","Minimum order"),"maxOrderQty" to t("সর্বোচ্চ ক্রয়","Maximum order"),"basePrice" to t("মূল্য (৳)","Base price (BDT)"),"stockQuantity" to t("মজুত","Stock"),"stockAlertThreshold" to t("সতর্কতার সীমা","Low-stock threshold"))
 fields.forEach{(k,title)->value(k)?.let{Line(title,if(k in listOf("sku","name","brand","description"))it else l.digits(it))}}
 if(value("isCustomizable")=="true")Text(t("কাস্টম অর্ডার গ্রহণযোগ্য","Customization offered"))
 rows("variants").forEach{o->val txt=listOfNotNull(valOf(o,"sku"),valOf(o,"stockQuantity")?.let{t("স্টক ","Stock ")+l.digits(it)},valOf(o,"priceOverride")?.let{"৳"+l.digits(it)}).joinToString(" · ");Line(valOf(o,"variantName").orEmpty()+" · "+valOf(o,"variantValue").orEmpty(),txt)}
 rows("priceTiers").forEach{o->Line(t("মূল্যের স্তর","Price tier"),l.digits(valOf(o,"minQty").orEmpty())+" – "+(valOf(o,"maxQty")?.let(l::digits)?:t("সীমাহীন","Open"))+" · ৳"+l.digits(valOf(o,"pricePerUnit").orEmpty()))}
 rows("specifications").forEach{o->Line(valOf(o,"specName").orEmpty(),valOf(o,"specValue").orEmpty())}
 rows("images").forEach{o->val url=valOf(o,"imageUrl");if(url!=null)Line(if(url==value("thumbnailUrl"))t("প্রধান ছবি","Cover image")else t("ছবি","Image"),url.substringAfterLast('/'))}
 rows("videos").forEach{o->(valOf(o,"url")?:valOf(o,"videoUrl"))?.let{Line(t("ভিডিও","Video"),it.substringAfterLast('/'))}}
}
