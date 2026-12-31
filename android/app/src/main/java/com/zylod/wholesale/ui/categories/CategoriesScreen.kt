package com.zylod.wholesale.ui.categories

import android.net.Uri
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.TextButton
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.CategoryDto
import com.zylod.wholesale.ui.home.CategoryArtwork
import com.zylod.wholesale.ui.home.categoryKind
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** t233 page metadata — Kotlin registry entry for the Categories tab pageIds. */
data object CategoriesPageMeta : NativePageMeta() {
    override val pageId = "category-browser"
    override val title = "Categories"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.CATEGORIES
    override val endpoint = "api/categories"
    override val summary =
        "The full Zylod wholesale category directory, live from GET api/categories. " +
            "Tapping a category opens its native product listing."
    override val tabHint = "categories"
    override val bullets = listOf(
        "Counts are the real per-category product totals.",
        "Every category opens the native category-products page (api/products?category=…).",
        "The directory is cached on-device — offline shows the last saved tree.",
    )
    override val related = listOf(
        NativePageLink("category-products", "Category Products"),
        NativePageLink("search-results", "Search"),
        NativePageLink("all-products", "All Products"),
    )
}

/**
 * NATIVE Categories (t233). Tab-like destination (bottom bar visible,
 * categories tab highlighted, onBack == null): system Back pops to Home.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CategoriesScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
) {
    val context = LocalContext.current
    val vm: CategoriesViewModel = viewModel { CategoriesViewModel(context.applicationContext) }
    val state by vm.state.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) { vm.refresh() }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        zText("ক্যাটাগরি","Categories"),
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Black,
                        color = MaterialTheme.colorScheme.primary,
                    )
                },
                navigationIcon = {
                    if (onBack != null) {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Outlined.ArrowBack, zText("ফিরে যান","Go back"), tint = MaterialTheme.colorScheme.onSurface)
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
            )
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            when {
                state.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
                state.error != null -> CategoriesErrorState(onRetry = vm::refresh)
                else -> CategoriesList(state = state, openPage = openPage)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class,ExperimentalComposeUiApi::class)
@Composable
private fun CategoriesList(
    state: CategoriesUiState,
    openPage: (pageId: String, query: String) -> Unit,
) {
    val lang=LocalZylodLanguage.current
    val t=lang::choose
    var search by rememberSaveable{mutableStateOf("")}
    var selected by rememberSaveable{mutableStateOf<String?>(null)}
    val all=remember(state.categories){directoryCategories(state.categories)}
    val rows=remember(all,search){ val q=search.trim(); if(q.isBlank())all else all.filter{it.category.name.contains(q,ignoreCase=true)||it.category.slug?.contains(q,ignoreCase=true)==true} }
    val parent=all.firstOrNull{it.category.id==selected}?.category
    if(parent!=null)ModalBottomSheet(onDismissRequest={selected=null},modifier=Modifier.semantics{testTagsAsResourceId=true}){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(parent.name,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text(t("উপক্যাটাগরি বাছুন","Choose a subcategory"))
            val source=parent.slug?.takeIf(String::isNotBlank)
            Button(onClick={selected=null;openPage("category-products",source?.let{"category="+Uri.encode(it)}?:"categoryId="+Uri.encode(parent.id))},
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("directory-all-"+parent.id)){Text(t("বিভাগের সব পণ্য","All products in this department"))}
            parent.children.filter{it.id.isNotBlank()&&it.name.isNotBlank()&&it.id!=parent.id}.distinctBy{it.id}.forEach{child->
                val slug=child.slug?.takeIf(String::isNotBlank)
                OutlinedButton(onClick={selected=null;openPage("category-products",slug?.let{"category="+Uri.encode(it)}?:"categoryId="+Uri.encode(child.id))},
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("directory-pick-"+child.id)){Text(child.name)}
            }
        }
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize().testTag("native-category-directory"),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item(key="directory-search"){
            OutlinedTextField(value=search,onValueChange={search=it},label={Text(t("ক্যাটাগরি খুঁজুন","Find a category"))},
                singleLine=true,modifier=Modifier.fillMaxWidth().testTag("directory-search"))
        }
        if (state.offline) {
            item(key = "offline-banner", contentType = "banner") { OfflineBanner(state.savedAt) }
        }
        item(key = "meta", contentType = "meta") {
            Text(
                t(lang.digits(rows.size.toString())+"টি ক্যাটাগরি · "+lang.digits(state.categories.size.toString())+"টি মূল বিভাগ","${rows.size} categories · ${state.categories.size} top-level"),
                fontSize = 11.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (rows.isEmpty()) item(key = "empty") {
            Text(if(search.isNotBlank())t("মিলছে এমন ক্যাটাগরি নেই।","No matching categories.") else if (state.offline) t("সংরক্ষিত তালিকায় কোনো ক্যাটাগরি নেই।","The saved category directory is empty.") else t("বর্তমানে কোনো ক্যাটাগরি পাওয়া যাচ্ছে না।","No categories available right now."),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(12.dp).testTag("native-category-empty"))
        }
        items(rows, key = { "cat-${it.category.id}" }, contentType = { "category" }) { row ->
            CategoryRow(row.category, openPage, depth = row.depth,selectChildren={selected=row.category.id})
        }
        item(key = "spacer", contentType = "spacer") { Spacer(Modifier.height(4.dp)) }
    }
}

@Composable
private fun CategoryRow(
    category: CategoryDto,
    openPage: (pageId: String, query: String) -> Unit,
    depth: Int = 0,
    selectChildren:()->Unit,
) {
    val slug = category.slug?.takeIf(String::isNotBlank)
    val counts = directoryCountText(category,LocalZylodLanguage.current)
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)),
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = (depth.coerceAtMost(3) * 14).dp)
            .testTag("native-category-" + category.id)
            .clickable { openPage("category-products",slug?.let{"category="+Uri.encode(it)}?:"categoryId="+Uri.encode(category.id)) },
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(12.dp)) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(38.dp)
                    .background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(10.dp)),
            ) {
                CategoryArtwork(categoryKind(category), Modifier.size(29.dp))
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    category.name,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                )
                if (counts != null) Text(
                    counts,
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if(category.children.any{it.id.isNotBlank()&&it.id!=category.id})IconButton(onClick=selectChildren,modifier=Modifier.size(48.dp).testTag("directory-subcategories-"+category.id)){
                Icon(ZylodIcons.glyph("ExpandMore"),zText("উপক্যাটাগরি বাছুন","Choose a subcategory"))
            } else Icon(
                ZylodIcons.glyph("ChevronRight"),
                null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(16.dp),
            )
        }
    }
}

@Composable
private fun OfflineBanner(savedAt:Long?) {
    val lang=LocalZylodLanguage.current
    val stamp=savedAt?.takeIf{it>0}?.let{java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT,java.text.DateFormat.SHORT,java.util.Locale.forLanguageTag(if(lang.code=="bn")"bn-BD" else "en")).format(java.util.Date(it))}
    val warning = com.zylod.wholesale.ui.theme.LocalZylodExtra.current.warning
    Surface(
        color = warning.copy(alpha = 0.08f),
        border = BorderStroke(1.dp, warning.copy(alpha = 0.25f)),
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
            Icon(Icons.Outlined.CloudOff, null, tint = warning, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(
                lang.choose("বর্তমান তালিকা যাচাই করা যায়নি। সংরক্ষিত ক্যাটাগরি","Showing saved categories; the current directory could not be verified")+(stamp?.let{" · "+lang.digits(it)}?:""),
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurface,
            )
        }
    }
}

@Composable
private fun CategoriesErrorState(onRetry: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 32.dp),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(80.dp)
                .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(50)),
        ) {
            Icon(Icons.Outlined.CloudOff, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(36.dp))
        }
        Text(
            zText("ক্যাটাগরি লোড করা যায়নি","Can't load categories"),
            fontSize = 16.sp,
            fontWeight = FontWeight.Black,
            modifier = Modifier.padding(top = 16.dp),
        )
        Text(
            zText("এই ডিভাইসে সংরক্ষিত তালিকা নেই। সংযুক্ত হয়ে আবার চেষ্টা করুন।","No directory is saved on this device. Connect and try again."),
            fontSize = 12.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 4.dp),
        )
        Button(
            onClick = onRetry,
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
            ),
            modifier = Modifier
                .padding(top = 24.dp)
                .height(48.dp),
        ) {
            Text(zText("আবার চেষ্টা করুন","Retry"), fontSize = 13.sp, fontWeight = FontWeight.Bold)
        }
    }
}
