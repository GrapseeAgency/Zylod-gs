package com.zylod.wholesale.ui.search

import androidx.compose.runtime.*
import androidx.compose.material3.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.AccountRow
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import kotlinx.coroutines.CancellationException
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

@Composable internal fun PublicCategoryDiscovery(back:(()->Unit)?,open:(String,String)->Unit){
 val t=LocalZylodLanguage.current::choose;val ctx=LocalContext.current.applicationContext
 var retry by remember{mutableIntStateOf(0)};var busy by remember{mutableStateOf(true)};var data by remember{mutableStateOf<PublicHistoryDiscovery?>(null)}
 LaunchedEffect(retry){busy=true;data=null
   try{val base=ServerConfig.resolve(ctx).trimEnd('/');val api=Retrofit.Builder().baseUrl(base+"/").client(OkHttpClient.Builder().followRedirects(false).build())
       .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build().create(PrivateHistoryApi::class.java)
       val r=api.discover();data=r.body()?.takeIf{r.isSuccessful&&it.valid()}?.discovery}
   catch(e:CancellationException){throw e}catch(_:Exception){}finally{busy=false}}
 AuthReferenceFrame(t("ক্যাটালগে আবিষ্কার","Explore the catalog"),back?:{},t("আবার পড়ুন","Refresh"),{retry++},busy=busy){
    Text(t("প্রকাশ্য অনুসন্ধান র‌্যাঙ্কিং নেই","No public search ranking"),Modifier.testTag("history-public-not-ranking"),style=MaterialTheme.typography.titleLarge)
    Text(t("এখানে প্রকাশিত ক্যাটাগরি দেখানো হয়, কারও ব্যক্তিগত অনুসন্ধান নয়।","These are published catalog categories, not anyone’s private searches."))
    val d=data;if(d==null&&!busy)Text(t("ক্যাটাগরি যাচাই করা যায়নি।","Published categories could not be verified."))
    d?.items?.forEachIndexed{i,c->AccountRow(c.name,null,"GridView","history-public-category-"+i){open("category-products","categoryId="+encodedHistory(c.id))}}
 }
}
