package com.zylod.wholesale.ui.compare

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.discovery.DiscoveryProduct
import com.zylod.wholesale.ui.home.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.nav.RouteOwnership
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

private class NativeCompareFactory(private val context: Context) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T: ViewModel> create(modelClass: Class<T>): T = NativeCompareViewModel(context) as T
}
@Composable
internal fun NativeCompareScreen(detail: Boolean, onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    val context = LocalContext.current
    val vm: NativeCompareViewModel = viewModel(key = if (detail) "compare-details" else "compare-products",
        factory = NativeCompareFactory(context.applicationContext))
    val s by vm.state.collectAsStateWithLifecycle()
    var picker by remember { mutableStateOf(false) }
    var viewOne by remember { mutableStateOf(false) }
    var pickerQuery by remember { mutableStateOf("") }
    val p = homePalette()
    val language = LocalZylodLanguage.current
    LaunchedEffect(query) {
        val ids = compareIds(RouteOwnership.queryParam(query,"productIds").ifBlank { RouteOwnership.queryParam(query,"ids") })
        vm.start(ids, compareVariants(RouteOwnership.queryParam(query,"variantIds"), ids))
    }
    fun pick() {
        picker=true
        vm.findProducts(pickerQuery)
    }
    val available = s.ids.zip(s.products).mapNotNull { (id,row) -> row?.takeIf { it.id == id } }
    val actualProjections = available.map { nativeCompareProjection(it,s.variants[it.id]) }
    val complete = available.size == s.ids.size
    AuthReferenceFrame(
        title = if (detail) zText("তুলনার বিস্তারিত","Comparison details") else zText("পণ্য তুলনা","Product comparison"),
        modifier = Modifier.testTag("design-026-compare"),
        onBack = onBack,
        action = if (detail) zText("ফিরে যান","Go back") else if (s.ids.size < 2) zText("পণ্য যোগ করুন","Add products") else zText("পণ্য দেখুন","View product"),
        enabled = detail || s.ids.size < 2 || !s.loading && available.isNotEmpty(),
        onAction = { if (detail) onBack?.invoke() else if (s.ids.size < 2) pick() else viewOne=true },
    ) {
        Text(zText("সরবরাহকারীর পণ্যের শর্ত তুলনা করুন","Compare supplier product terms"),fontSize=16.sp,fontWeight=FontWeight.Bold)
        Text(zText("একবারে ২–৪টি পণ্য। তুলনা অস্থায়ী; অর্ডার বা স্টক সংরক্ষণ নয়।","Compare 2–4 products at once. This is a temporary comparison, not an order or stock reservation."),
            fontSize=13.sp,color=p.muted)
        Row(verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            Text(language.digits(s.ids.size.toString()) + " / " + language.digits("4") + " " + zText("নির্বাচিত","selected"),Modifier.weight(1f))
            OutlinedButton(onClick={pick()},enabled=s.ids.size<4,modifier=Modifier.heightIn(min=48.dp).testTag("compare-add-products")) {
                Text(zText("পণ্য যোগ করুন","Add product"))
            }
        }
        if (s.loading) LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
        if (s.error) {
            AuthReferenceStatus(zText("বর্তমান তুলনা লোড হয়নি। পণ্য বেছে আবার চেষ্টা করুন।","Could not load the current comparison. Choose products and retry."))
            AuthReferenceLink(zText("আবার চেষ্টা করুন","Retry"),vm::refresh,enabled=s.ids.size>=2)
        }
        if (s.ids.isEmpty()) AuthReferenceStatus(zText("তুলনার জন্য পণ্য বেছে নিন।","Choose products for comparison."),isError=false)
        else if (s.ids.size == 1) {
            AuthReferenceStatus(zText("একটি পণ্য নির্বাচিত হয়েছে। তুলনার জন্য আরেকটি যোগ করুন।","One product selected. Add one more to compare."),isError=false)
            AuthReferenceLink(zText("নির্বাচন বাদ দিন","Remove selection"),{vm.remove(s.ids.first())})
        } else if (s.products.isNotEmpty()) {
            if (s.missing) AuthReferenceStatus(zText("নির্বাচিত কিছু পণ্য আর উপলব্ধ নেই। কোনো বিকল্প পণ্য নিজে থেকে যোগ করা হয়নি।",
                "Some selected products are no longer available. No substitute was selected."))
            CompareProductColumns(s, vm::remove, vm::selectVariant, openPage)
            if (complete && actualProjections.size>=2) {
                AuthReferenceStatus(if (compareLikeForLike(actualProjections))
                    zText("একই ক্রয় একক ও ন্যূনতম অর্ডারের শর্ত। সরবরাহকারী ও পরিবহন খরচ পৃথকভাবে যাচাই করুন।",
                        "Same purchase basis and MOQ. Verify suppliers and freight separately.")
                else zText("পণ্যের ক্রয় একক, প্যাক বা ন্যূনতম অর্ডারের শর্ত ভিন্ন বা অসম্পূর্ণ। সরাসরি কম দামের দাবি করা হয় না।",
                    "Purchase basis, pack or MOQ differs or is incomplete. No direct cheapest-price claim is made."),
                    isError=false)
            }
            CompareTable(s)
            if (!detail) AuthReferenceLink(zText("তুলনার বিস্তারিত","Comparison details"),{
                openPage("compare-products","productIds="+Uri.encode(s.ids.joinToString(","))+
                    "&variantIds="+Uri.encode(s.variants.entries.joinToString(","){it.key+":"+it.value}))
            })
        } else if (s.ids.size>=2 && !s.loading) s.ids.forEach { id ->
            AuthReferenceLink(zText("নির্বাচন বাদ দিন","Remove selection") + ": " + id.takeLast(8),{vm.remove(id)})
        }
    }
    if (picker) AlertDialog(
        onDismissRequest={picker=false},
        title={Text(zText("তুলনায় পণ্য যোগ","Add products to compare"))},
        text={
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Text(language.digits(s.ids.size.toString()) + " / " + language.digits("4") + " " + zText("নির্বাচিত","selected"),fontSize=13.sp)
                OutlinedTextField(pickerQuery,{pickerQuery=it.take(200)},singleLine=true,label={Text(zText("পণ্য খুঁজুন","Search products"))},
                    modifier=Modifier.fillMaxWidth().testTag("compare-picker-query"))
                TextButton(onClick={vm.findProducts(pickerQuery)},modifier=Modifier.heightIn(min=48.dp)) { Text(zText("খুঁজুন","Search")) }
                if(s.pickerLoading) LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
                if(s.pickerError) AuthReferenceStatus(zText("পণ্য লোড হয়নি। আবার চেষ্টা করুন।","Could not load products. Retry."))
                LazyColumn(Modifier.heightIn(max=310.dp),verticalArrangement=Arrangement.spacedBy(6.dp)) {
                    items(s.picker,key={it.row.id}) { product ->
                        ComparePickerCard(product,s.origin,product.row.id in s.ids,s.ids.size<4,{vm.add(product)},openPage)
                    }
                    if(s.pickerPage<s.pickerPages) item {
                        TextButton(onClick=vm::moreProducts,enabled=!s.pickerLoading,modifier=Modifier.heightIn(min=48.dp)) {
                            Text(if(s.pickerError) zText("আবার চেষ্টা করুন","Retry") else zText("আরও ফলাফল","More results"))
                        }
                    }
                    if(!s.pickerLoading && !s.pickerError && s.picker.isEmpty()) item { Text(zText("মিলেছে এমন পণ্য নেই।","No matching products.") ) }
                }
            }
        },
        confirmButton={TextButton(onClick={picker=false}){Text(zText("ঠিক আছে","Done"))}},
    )
    if(viewOne) AlertDialog(
        onDismissRequest={viewOne=false},title={Text(zText("পণ্য দেখুন","View product"))},
        text={Column(Modifier.fillMaxWidth()) {
            available.forEach { row ->
                AuthReferenceLink(row.name,{
                    viewOne=false; openPage("product-detail",detailQuery(row.id,nativeCompareProjection(row,s.variants[row.id]).chosen?.id))
                })
            }
        }},confirmButton={TextButton(onClick={viewOne=false}){Text(zText("বন্ধ করুন","Close"))}}
    )
}
private fun detailQuery(id:String,variant:String?) = "productId="+Uri.encode(id)+(variant?.let{"&variantId="+Uri.encode(it)}?:"")

@Composable private fun ComparePickerCard(product:DiscoveryProduct,origin:String?,selected:Boolean,canAdd:Boolean,
    add:()->Unit,openPage:(String,String)->Unit) {
    val p=homePalette()
    val display=homeCommercialText(product.offer,LocalZylodLanguage.current)
    Surface(shape=RoundedCornerShape(12.dp),color=p.card,border=BorderStroke(1.dp,p.border),modifier=Modifier.fillMaxWidth()) {
        Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(4.dp)) {
            Text(product.row.name,fontWeight=FontWeight.Bold,fontSize=14.sp)
            product.optionMatch?.let { match -> Text("SKU: "+match.sku+(if(match.variantId!=null) " · "+match.variantValue.orEmpty() else ""),fontSize=12.sp) }
            Text(display.price+(display.each?.let{" / "+it}?:""),color=p.red,fontSize=14.sp)
            display.minimum?.let{Text(it,fontSize=12.sp)}
            display.contents?.let{Text(it,fontSize=12.sp)}
            Row(horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                TextButton(onClick=add,enabled=!selected&&canAdd,modifier=Modifier.heightIn(min=48.dp).weight(1f).testTag("compare-picker-add-"+product.row.id)) {
                    Text(if(selected)zText("নির্বাচিত","Selected")else zText("যোগ করুন","Add"))
                }
                TextButton(onClick={openPage("product-detail",detailQuery(product.row.id,product.optionMatch?.variantId))},modifier=Modifier.heightIn(min=48.dp).weight(1f)) {
                    Text(zText("পণ্য দেখুন","View"))
                }
            }
        }
    }
}
@Composable private fun CompareProductColumns(s:NativeCompareState,remove:(String)->Unit,selectVariant:(String,String?)->Unit,openPage:(String,String)->Unit) {
    val p=homePalette()
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        s.ids.forEachIndexed { index,id ->
            val row=s.products.getOrNull(index)
            Surface(shape=RoundedCornerShape(12.dp),color=p.card,border=BorderStroke(1.dp,p.border),modifier=Modifier.width(166.dp).testTag("compare-column-"+id)) {
                Column(Modifier.padding(9.dp),verticalArrangement=Arrangement.spacedBy(7.dp)) {
                    if(row==null) Text(zText("পণ্য আর উপলব্ধ নয়","Product unavailable"),fontWeight=FontWeight.Bold)
                    else {
                        val projection=nativeCompareProjection(row,s.variants[id])
                        val url=resolveHomeImage(row.image?:row.thumbnailUrl,s.origin)
                        Box(Modifier.fillMaxWidth().aspectRatio(1.3f).clip(RoundedCornerShape(9.dp)).background(p.photo),contentAlignment=Alignment.Center) {
                            if(url!=null) AsyncImage(model=url,contentDescription=row.name,contentScale=ContentScale.Fit,modifier=Modifier.fillMaxSize())
                            else Icon(ZylodIcons.glyph("Package"),null,tint=p.muted,modifier=Modifier.size(30.dp))
                        }
                        Text(row.name,fontWeight=FontWeight.Bold,fontSize=14.sp)
                        Text(priceText(projection),color=p.red,fontWeight=FontWeight.Bold,fontSize=15.sp)
                        if(row.requiresVariant==true) {
                            Text(if(projection.chosen!=null) (projection.chosen.variantName.orEmpty()+": "+projection.chosen.variantValue.orEmpty())
                                else zText("নির্দিষ্ট বিকল্প নির্বাচন করুন","Select exact option"),fontSize=12.sp)
                            var chooser by remember(id){mutableStateOf(false)}
                            OutlinedButton(onClick={chooser=true},shape=RoundedCornerShape(8.dp),modifier=Modifier.heightIn(min=48.dp).fillMaxWidth()) {
                                Text(zText("বিকল্প","Option"))
                            }
                            if(chooser) AlertDialog(
                                onDismissRequest={chooser=false},
                                title={Text(zText("বিকল্প বাছুন","Choose option"))},
                                text={Column(Modifier.heightIn(max=350.dp).verticalScroll(rememberScrollState())) {
                                    AuthReferenceLink(zText("কোনো নির্দিষ্ট বিকল্প নয়","No specific option"),{selectVariant(id,null);chooser=false})
                                    row.variants.orEmpty().filter { validRecordedVariantIdentity(it.variantName,it.variantValue,it.skuWire) }.forEach { v ->
                                        AuthReferenceLink(v.variantName.orEmpty()+": "+v.variantValue.orEmpty()+
                                            (recordedSku(v.skuWire)?.let{" · "+it}?:""),{selectVariant(id,v.id);chooser=false})
                                    }
                                }},
                                confirmButton={TextButton(onClick={chooser=false}) { Text(zText("বন্ধ করুন","Close")) }}
                            )
                        }
                        TextButton(onClick={openPage("product-detail",detailQuery(id,projection.chosen?.id))},modifier=Modifier.heightIn(min=48.dp)) {
                            Text(zText("পণ্য দেখুন","View product"))
                        }
                    }
                    TextButton(onClick={remove(id)},modifier=Modifier.heightIn(min=48.dp)) {Text(zText("বাদ দিন","Remove"))}
                }
            }
        }
    }
}
@Composable private fun priceText(projection:CompareProjection):String {
    val l=LocalZylodLanguage.current
    val low=projection.minPrice ?: return zText("মূল্য নিশ্চিত নয়","Price unavailable")
    val high=projection.maxPrice ?: return zText("মূল্য নিশ্চিত নয়","Price unavailable")
    val prefix=if(projection.offer.currency=="BDT")"৳"else projection.offer.currency+" "
    val amount=prefix+homeNumber(low,l)+(if(low!=high) " – "+prefix+homeNumber(high,l) else "")
    return amount+(projection.offer.orderUnit?.let{" / "+homeUnit(it,l)}?:"")
}
@Composable private fun CompareTable(s:NativeCompareState) {
    val p=homePalette()
    val l=LocalZylodLanguage.current
    val rows=s.products
    val projections=rows.map{it?.let{r->nativeCompareProjection(r,s.variants[r.id])}}
    val features=mutableListOf<Pair<String,List<String>>>()
    features.add(zText("MOQ-তে মূল্য","Price at MOQ") to projections.map{it?.let{q->priceText(q)}?:"—"})
    features.add(zText("ক্রয় একক","Purchase unit") to projections.map { projection ->
        projection?.offer?.orderUnit?.let { homeUnit(it,l) } ?: "—"
    })
    features.add(zText("প্যাকের পরিমাণ","Pack contents") to projections.map { projection ->
        projection?.offer?.packQuantity?.let { l.digits(it)+" "+homeUnit(projection.offer.baseUnit.orEmpty(),l) } ?: "—"
    })
    features.add(zText("ন্যূনতম অর্ডার","MOQ") to projections.map { projection ->
        projection?.moq?.let { l.digits(exactQuantityText(it))+" "+homeUnit(projection.offer.orderUnit.orEmpty(),l) } ?: "—"
    })
    features.add(zText("স্টকের অবস্থা","Availability") to projections.map { projection ->
        if(projection==null)"—"else if(projection.minPrice!=null)zText("MOQ পাওয়া যায়","MOQ available")else zText("নিশ্চিত নয়","Not confirmed")
    })
    features.add(zText("সরবরাহকারী","Supplier") to rows.map { it?.supplier?.companyName?.takeIf(String::isNotBlank)?:"—" })
    features.add(zText("ডেলিভারি","Delivery") to rows.map { if(it==null)"—"else zText("আলাদা করে যাচাই করুন","Verify separately") })
    val specNames=rows.filterNotNull().flatMap { it.specifications.mapNotNull{spec->spec.specName?.takeIf(String::isNotBlank)} }.distinct()
    specNames.forEach { name ->
        features.add(name to rows.map { row->row?.specifications?.firstOrNull{it.specName==name}?.specValue?.takeIf(String::isNotBlank)?:"—" })
    }
    Surface(shape=RoundedCornerShape(12.dp),color=p.card,border=BorderStroke(1.dp,p.border),modifier=Modifier.fillMaxWidth()) {
        Column(Modifier.horizontalScroll(rememberScrollState()).padding(8.dp)) {
            Row {
                Text(zText("বৈশিষ্ট্য","Feature"),Modifier.width(116.dp).padding(8.dp),fontWeight=FontWeight.Bold,fontSize=13.sp)
                rows.forEachIndexed{index,_->Text(zText("পণ্য ","Product ")+l.digits((index+1).toString()),Modifier.width(148.dp).padding(8.dp),fontWeight=FontWeight.Bold,fontSize=13.sp)}
            }
            features.forEach{(name,values)->
                HorizontalDivider(color=p.border)
                Row {
                    Text(name,Modifier.width(116.dp).padding(8.dp),fontWeight=FontWeight.SemiBold,fontSize=13.sp)
                    values.forEach{value->Text(value,Modifier.width(148.dp).padding(8.dp),fontSize=13.sp)}
                }
            }
        }
    }
}
