package com.zylod.wholesale.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.ui.catalog.CatalogBrowseScreen
import com.zylod.wholesale.ui.discovery.DiscoveryMode
import com.zylod.wholesale.ui.discovery.DiscoveryScreen
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.theme.zText

data object WholesaleCatalogPageMeta : NativePageMeta() {
    override val pageId = "wholesale-catalog"
    override val title = "পাইকারি ক্যাটালগ"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint = "api/products"
    override val summary = "Published product and supplier catalog with scoped price and MOQ."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("price-list","Price list"), NativePageLink("supplier-products","Supplier products"))
}
@Composable fun WholesaleCatalogScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    var supplierView by rememberSaveable(query){mutableStateOf(false)}
    val holder=rememberSaveableStateHolder()
    BackHandler(supplierView){supplierView=false}
    Column(Modifier.fillMaxSize()){
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal=12.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            FilterChip(selected=!supplierView,onClick={supplierView=false},label={Text(zText("সকল পণ্য","All products"))},modifier=Modifier.heightIn(min=48.dp))
            FilterChip(selected=supplierView,onClick={supplierView=true},label={Text(zText("প্রস্তুতকারক","Suppliers"))},modifier=Modifier.heightIn(min=48.dp))
            TextButton(onClick={openPage("price-list",query)},modifier=Modifier.heightIn(min=48.dp)){Text(zText("মূল্য তালিকা","Price list"))}
            TextButton(onClick={openPage("category-browser","")},modifier=Modifier.heightIn(min=48.dp)){Text(zText("ক্যাটাগরি","Categories"))}
        }
        Box(Modifier.weight(1f)){
            holder.SaveableStateProvider(if(supplierView)"catalog-suppliers" else "catalog-products"){
                if(supplierView)DiscoveryScreen(DiscoveryMode.SUPPLIERS,{supplierView=false},{page,q->
                    if(page=="supplier-listing")openPage("supplier-products",q)else openPage(page,q)
                })else CatalogBrowseScreen(false,query,onBack,openPage)
            }
        }
    }
}
