package com.zylod.wholesale.ui.seller

import android.content.Context
import android.content.SharedPreferences
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import com.zylod.wholesale.ui.wishlist.*

@Composable private fun ShopRows(content:@Composable ColumnScope.()->Unit){OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(9.dp),content=content)}}
@Composable private fun ShopFactLink(label:String,action:String,tag:String,go:()->Unit){
 Row(Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag).clickable(onClick=go),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
   Text(label,Modifier.weight(1.2f),style=MaterialTheme.typography.bodySmall);Text(action,Modifier.weight(.8f),style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.SemiBold,textAlign=androidx.compose.ui.text.style.TextAlign.End)
 }
}
@Composable private fun ShopGrid(rows:List<StoreListing>,shop:PublicStore,l:ZylodLanguage,open:(String,String)->Unit){
 BoxWithConstraints(Modifier.fillMaxWidth().testTag("shop-product-grid")){
    val n=when{maxWidth<270.dp||LocalDensity.current.fontScale>=1.6f->1;maxWidth>=670.dp->3;else->2}
    Column(verticalArrangement=Arrangement.spacedBy(8.dp)){rows.chunked(n).forEach{group->Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){group.forEach{item->
       Box(Modifier.weight(1f)){ShelfCatalogTile(item.tile(shop.companyName),l,"shop-product-"+item.id){open("product-detail","productId="+Uri.encode(item.id))}}
    };repeat(n-group.size){Spacer(Modifier.weight(1f))}}}}
 }
}
@Composable internal fun PublicStoreScreen(page:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val context=LocalContext.current;val ctx=context.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val u=remember(query){Uri.parse("https://store.invalid/?"+query.removePrefix("?"))};val keys=u.queryParameterNames;val id=u.getQueryParameter("supplierId")?:u.getQueryParameter("id")
 val target=when(page){"store-story-about"->"story";"store-featured-products"->"products";else->u.getQueryParameter("view")?:"shop"}
 val valid=keys.all{it in setOf("view","id","supplierId")&&u.getQueryParameters(it).size==1}&&!(keys.contains("id")&&keys.contains("supplierId"))&&target in setOf("shop","story","products","contact","reviews","inquiry")
 val vm:PublicStoreViewModel=viewModel(key="exact-store-"+page){PublicStoreViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 fun start(){vm.enter(id,valid)}
 DisposableEffect(page,query){val prefs=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val f=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k in setOf("auth_token","native_base_url"))start()}
 prefs.registerOnSharedPreferenceChangeListener(f);cfg.registerOnSharedPreferenceChangeListener(f);start();onDispose{prefs.unregisterOnSharedPreferenceChangeListener(f);cfg.unregisterOnSharedPreferenceChangeListener(f);vm.leave()}}
 val p=s.shop?.takeIf{vm.live()&&it.valid(s.selected.orEmpty())};val unknown=t("প্রকাশিত তথ্য নেই","Not published")
 var mode by rememberSaveable(page,query,s.selected){mutableStateOf(target)};var more by remember{mutableStateOf(false)}
 fun back(){if(mode==target)onBack?.invoke()else mode=target}
 BackHandler(mode!=target){back()}
 LaunchedEffect(mode,p?.id){if(mode=="reviews"&&p!=null)vm.loadReviews()}
 fun catalog(){if(p!=null)open("supplier-products","supplierId="+Uri.encode(p.id))}
 val action=when{p==null&&s.issue=="login"->t("প্রবেশ করুন","Sign in");p==null->t("আবার পড়ুন","Read again");mode=="shop"->t("দোকানের পণ্য","Store products");mode=="products"->t("পণ্য দেখুন","Browse products");else->t("ফিরে যান","Go back")}
 key(mode,p?.id){AuthReferenceFrame(t("বিক্রেতার দোকান","Seller storefront"),::back,action,{when{p==null&&s.issue=="login"->open("login","");p==null->start();mode=="shop"->mode="products";mode=="products"->catalog();else->back()}},busy=s.busy,onMore=if(p!=null)({more=true})else null){
   when{
    p==null->if(!s.busy)Text(when(s.issue){"scope"->t("দোকানের সুনির্দিষ্ট পরিচয় মেলেনি।","This link does not identify one store.");"login"->t("নিজের দোকানের জন্য বিক্রেতা হিসেবে প্রবেশ করুন। প্রকাশ্য দোকান দেখতে সেই দোকানের লিংক ব্যবহার করুন।","Sign in as a seller for your own shop, or open an exact public shop link.");"denied"->t("এই অ্যাকাউন্টের নিজস্ব বিক্রেতার দোকান নেই।","This account cannot open an owner storefront.");"missing"->t("এই প্রকাশ্য দোকানটি পাওয়া যায়নি।","This public shop was not found.");else->t("দোকানের বর্তমান তথ্য যাচাই হয়নি।","Current shop details could not be verified.")},Modifier.testTag("shop-gate"))
    mode=="shop"->{
       OutlinedCard(Modifier.fillMaxWidth().testTag("shop-identity")){Row(Modifier.padding(12.dp),horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically){
         if(!p.storeCustomization?.logoUrl.isNullOrBlank())ListingImage(p.storeCustomization?.logoUrl,p.companyName,Modifier.size(60.dp),"shop-logo")
         else Box(Modifier.size(58.dp).background(MaterialTheme.colorScheme.primaryContainer,CircleShape),contentAlignment=Alignment.Center){Text(p.companyName.take(1),color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.headlineMedium)}
         Column{Text(p.companyName,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);Text(t("প্রকাশ্য পাইকারি দোকান","Public wholesale store"),style=MaterialTheme.typography.bodySmall)}
       }}
       ShopRows{ProfileFact(t("প্রকাশ্য গুদামের জেলা","Public warehouse districts"),p.warehouses.mapNotNull{it.district?.trim()?.takeIf(String::isNotBlank)}.distinct().joinToString(" · ").ifBlank{unknown})
          ProfileFact(t("পণ্য","Products"),l.digits(p.counts.products.toString()));ShopFactLink(t("সরবরাহকারীর তথ্য","About the supplier"),t("দেখুন","View"),"shop-story"){mode="story"}
          ShopFactLink(t("যোগাযোগ","Contact"),t("দেখুন","View"),"shop-contact-open"){mode="contact"}}
       Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){Text(t("দোকানের পণ্য","Store products"),Modifier.weight(1f),fontWeight=FontWeight.Bold);TextButton({mode="products"},modifier=Modifier.testTag("shop-all")){Text(t("সব দেখুন","See all"))}}
       if(p.products.isEmpty())Text(t("কোনো প্রকাশিত পণ্য নেই।","No published products."),Modifier.testTag("shop-empty"))else ShopGrid(p.products.take(2),p,l,open)
    }
    mode=="story"->{Text(t("দোকানের পরিচিতি","About this shop"),Modifier.testTag("shop-story-page"),style=MaterialTheme.typography.titleLarge)
       ShopRows{ProfileFact(t("দোকান","Shop"),p.companyName);ProfileFact(t("বিবরণ","Story"),p.bio()?:unknown)
         ProfileFact(t("বাজারের যাচাই","Marketplace review"),if(p.verificationStatus=="approved")t("বাজারে অনুমোদিত","Marketplace approved")else t("বর্তমান অনুমোদনের প্রমাণ নেই","No current approval recorded"))
         ShopFactLink(t("পণ্য","Products"),t("দেখুন","View"),"shop-story-products"){mode="products"}}}
    mode=="products"->{Text(t("দোকানের পণ্য","Store products"),Modifier.testTag("shop-goods-page"),style=MaterialTheme.typography.titleLarge)
       ShopRows{ProfileFact(t("পণ্য","Goods"),t("সরবরাহকারীর প্রকাশিত পণ্য","Published supplier listings"));ShopFactLink(t("ক্যাটাগরি ও ফিল্টার","Categories and filters"),t("নির্বাচন","Choose"),"shop-filter"){catalog()}
          ProfileFact(t("সংরক্ষণ","Save"),t("নির্দিষ্ট পণ্য খুলে পছন্দের তালিকায় রাখুন।","Open the exact product to save it."))}
       val grid=storeDisplayProducts(p)
       Text(t("প্রকাশিত পণ্য","Published listings")+" · "+l.digits(p.counts.products.toString()),fontWeight=FontWeight.Bold)
       if(grid.isEmpty())Text(t("কোনো প্রকাশিত পণ্য নেই।","No published products."),Modifier.testTag("shop-empty"))else ShopGrid(grid,p,l,open)
       if(p.products.size<p.counts.products)TextButton({catalog()},modifier=Modifier.testTag("shop-complete-catalog")){Text(t("সম্পূর্ণ পণ্য তালিকা","Full catalog"))}}
    mode=="contact"->{Text(t("দোকানের যোগাযোগ","Contact the shop"),Modifier.testTag("shop-contact-page"),style=MaterialTheme.typography.titleLarge)
       ShopRows{ProfileFact(t("বিক্রেতা","Seller"),p.companyName);AccountRow(t("ব্যক্তিগত প্রশ্ন","Private inquiry"),t("শুধু ক্রেতা ও এই দোকান","Buyer and this shop"),"Message","shop-question"){mode="inquiry"}
         AccountRow(t("রিভিউ","Reviews"),l.digits(p.ratingCount.toString()),"Star","shop-reviews"){mode="reviews"}}}
    mode=="reviews"->{Text(t("দোকানের রিভিউ","Shop reviews"),Modifier.testTag("shop-reviews-page"),style=MaterialTheme.typography.titleLarge);Text(p.companyName)
       if(s.reviewProblem)TextButton({vm.loadReviews(s.next!=null)}){Text(t("রিভিউ আবার পড়ুন","Reload reviews"))}
       if(s.reviewing)LinearProgressIndicator(Modifier.fillMaxWidth())
       s.reviewCount?.let{Text(t("মোট রিভিউ: ","Total reviews: ")+l.digits(it.toString()))}
       if(s.reviewCount==0)Text(t("এখনো প্রকাশিত রিভিউ নেই।","No published reviews yet."))
       s.reviews.forEach{r->ShopRows{Text(l.digits(r.rating.toString())+l.choose("/৫","/5"));r.comment?.takeIf(String::isNotBlank)?.let{Text(it)}}}
       if(s.next!=null)TextButton({vm.loadReviews(true)},enabled=!s.reviewing){Text(t("আরও রিভিউ","More reviews"))}}
    mode=="inquiry"->{StoreInquiryPanel(p,s.origin.orEmpty(),open)}
   }
 }}
 if(more&&p!=null){val legal=s.origin?.takeIf{it=="https://zylod.com"||it=="https://www.zylod.com"}
    AlertDialog(onDismissRequest={more=false},title={Text(p.companyName)},text={Column{
      Text(t("এই নির্দিষ্ট প্রকাশ্য দোকানের লিংক। অ্যাকাউন্টের কোনো তথ্য যুক্ত হবে না।","Link to this exact public store, without account information."))
      if(legal!=null)TextButton({val intent=Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,legal+p.canonicalPath);more=false;context.startActivity(Intent.createChooser(intent,null))},modifier=Modifier.testTag("shop-share")){Text(t("দোকানের লিংক শেয়ার করুন","Share shop link"))}
      if(s.ownerResolved)TextButton({more=false;open("store-customization","")}){Text(t("নিজের দোকান সম্পাদনা","Edit your own shop"))}
    }},confirmButton={TextButton({more=false}){Text(t("বন্ধ করুন","Close"))}})}
}
