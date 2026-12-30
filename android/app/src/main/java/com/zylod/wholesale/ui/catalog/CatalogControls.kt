package com.zylod.wholesale.ui.catalog

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.ZylodLanguage

internal fun CatalogFilterIssue.label(l:ZylodLanguage)=when(this){
    CatalogFilterIssue.Category->l.choose("সঠিক ক্যাটাগরি বেছে নিন।","Choose a category to browse.")
    CatalogFilterIssue.Parameters->l.choose("এই ফিল্টারগুলোর কিছু একসঙ্গে প্রয়োগ করা যায় না।","These filters could not be applied together.")
    CatalogFilterIssue.Price->l.choose("দামের সঠিক সীমা লিখুন। সর্বনিম্ন দাম সর্বোচ্চ দামের বেশি নয়।","Enter a valid price range; the minimum cannot exceed the maximum.")
    CatalogFilterIssue.Quantity->l.choose("ন্যূনতম অর্ডারের সীমা শূন্যের বেশি হতে হবে।","The maximum listing MOQ must be greater than zero.")
    CatalogFilterIssue.Sort->l.choose("সমর্থিত সাজানোর ধরন বেছে নিন।","Choose a supported sort.")
    CatalogFilterIssue.Page->l.choose("পৃষ্ঠা ও পৃষ্ঠায় পণ্যের সংখ্যা সঠিক নয়।","Invalid page or page size.")
}
@OptIn(ExperimentalMaterial3Api::class,ExperimentalComposeUiApi::class)
@Composable internal fun CatalogFilterSheet(q:BrowseCatalogQuery,onDismiss:()->Unit,onApply:(BrowseCatalogQuery)->Unit){
    val lang=LocalZylodLanguage.current;val t=lang::choose
    var lo by rememberSaveable{mutableStateOf(q.minPrice.orEmpty())}
    var hi by rememberSaveable{mutableStateOf(q.maxPrice.orEmpty())}
    var qty by rememberSaveable{mutableStateOf(q.maxMoq.orEmpty())}
    var supplier by rememberSaveable{mutableStateOf(q.supplier.orEmpty())}
    var sort by rememberSaveable{mutableStateOf(q.sortBy)}
    var direction by rememberSaveable{mutableStateOf(q.sortOrder)}
    var err by remember{mutableStateOf<CatalogFilterIssue?>(null)}
    val choices=listOf(Triple("soldCount","desc",t("বেশি বিক্রি","Best selling")),Triple("createdAt","desc",t("নতুন আগে","Newest first")),
        Triple("basePrice","asc",t("তালিকামূল্য কম থেকে বেশি","Listing price: low to high")),Triple("basePrice","desc",t("তালিকামূল্য বেশি থেকে কম","Listing price: high to low")),
        Triple("ratingAvg","desc",t("সর্বোচ্চ রেটিং","Highest rating")),Triple("name","asc",t("নাম অনুসারে","Name: A–Z")))
    ModalBottomSheet(onDismissRequest=onDismiss,modifier=Modifier.semantics { testTagsAsResourceId=true }){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().padding(horizontal=18.dp,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(t("ফিল্টার ও সাজান","Filter and sort"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text(t("তালিকামূল্যের সীমা","Listing-price range"),style=MaterialTheme.typography.titleMedium)
            Text(t("মূল তালিকামূল্য দিয়ে খোঁজা হয়। এটি প্যাক, ভ্যারিয়েন্ট বা পরিমাণভিত্তিক চূড়ান্ত দর নয়।",
                "This uses the listing’s base price, not a final pack, option or quantity-specific quote."))
            CatalogField(t("সর্বনিম্ন তালিকামূল্য","Minimum listing price"),lo,{lo=it;err=null},true,"catalog-filter-min")
            CatalogField(t("সর্বোচ্চ তালিকামূল্য","Maximum listing price"),hi,{hi=it;err=null},true,"catalog-filter-max")
            CatalogField(t("সর্বোচ্চ গ্রহণযোগ্য ন্যূনতম অর্ডার","Maximum acceptable listing MOQ"),qty,{qty=it;err=null},true,"catalog-filter-moq")
            CatalogField(t("সরবরাহকারীর নাম","Supplier name"),supplier,{supplier=it;err=null},tag="catalog-filter-supplier")
            q.supplierId?.let{Text(t("নির্দিষ্ট সরবরাহকারীর পণ্যেই অনুসন্ধান সীমাবদ্ধ।","This search stays within the selected supplier."))}
            Text(t("সাজানোর ধরন","Sort by"),style=MaterialTheme.typography.titleMedium)
            choices.forEach{(field,order,name)->
                FilterChip(selected=field==sort && order==direction,onClick={sort=field;direction=order;err=null},label={Text(name)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp))
            }
            err?.let{Text(it.label(lang),color=MaterialTheme.colorScheme.error,modifier=Modifier.testTag("catalog-filter-error"))}
            Button(onClick={
                val next=q.copy(startPage=1,minPrice=lo.trim().ifBlank{null},maxPrice=hi.trim().ifBlank{null},maxMoq=qty.trim().ifBlank{null},
                    supplier=supplier.trim().ifBlank{null},sortBy=sort,sortOrder=direction)
                val issue=catalogFilterIssue(next);if(issue!=null)err=issue else onApply(next)
            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("catalog-apply-filters")){Text(t("ফল দেখুন","Show results"))}
            TextButton(onClick=onDismiss,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t("বাতিল","Cancel"))}
        }
    }
}
@Composable private fun CatalogField(label:String,value:String,edit:(String)->Unit,numeric:Boolean=false,tag:String){
    OutlinedTextField(value=value,onValueChange=edit,label={Text(label)},singleLine=true,
        keyboardOptions=KeyboardOptions(keyboardType=if(numeric)KeyboardType.Decimal else KeyboardType.Text),modifier=Modifier.fillMaxWidth().testTag(tag))
}
