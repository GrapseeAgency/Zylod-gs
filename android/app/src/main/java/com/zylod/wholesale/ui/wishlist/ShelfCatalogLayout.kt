package com.zylod.wholesale.ui.wishlist

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.theme.ZylodLanguage

/** Media always comes from this exact live listing. No fabricated thumbnail or inherited image after withdrawal. */
@Composable internal fun ListingImage(path:String?,name:String?,modifier:Modifier,readyTag:String?=null){
 val ctx=LocalContext.current;val origin=ServerConfig.cached(ctx)?.trimEnd('/')
 val link=remember(path,origin){when{path.isNullOrBlank()->null;path.startsWith("/")&&!path.startsWith("//")->origin?.plus(path);path.startsWith("https://")->path;else->null}}
 var loaded by remember(link){mutableStateOf(false)}
 Box(modifier.then(if(loaded&&readyTag!=null)Modifier.testTag(readyTag)else Modifier).clip(RoundedCornerShape(10.dp)).background(MaterialTheme.colorScheme.surfaceVariant),contentAlignment=Alignment.Center){
    if(link==null)Icon(ZylodIcons.glyph("Inventory"),null,Modifier.size(26.dp),tint=MaterialTheme.colorScheme.onSurfaceVariant)
    else AsyncImage(model=link,contentDescription=name,modifier=Modifier.fillMaxSize(),contentScale=ContentScale.Crop,onSuccess={loaded=true},onError={loaded=false})
 }
}
@Composable internal fun ShelfCatalogTile(p:ShelfProduct,l:ZylodLanguage,tag:String,open:()->Unit){
 Surface(Modifier.fillMaxWidth().testTag(tag).clickable(onClick=open),shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
    Column(Modifier.padding(7.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
        ListingImage(p.image,p.name,Modifier.fillMaxWidth().aspectRatio(1.35f),"catalog-image-"+p.productId)
        Text(productTitle(p,l),fontWeight=FontWeight.Bold,style=MaterialTheme.typography.bodyMedium)
        p.supplier?.companyName?.let{Text(it,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)}
        Text(shelfQuote(p,l),style=MaterialTheme.typography.bodyMedium,fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary)
        p.moq?.let{Text(l.choose("ন্যূনতম ","MOQ ")+decimals(it,l)+" "+nativeShelfUnit(p,l),style=MaterialTheme.typography.labelSmall)}
    }
 }
}
/** Two merchandise columns at the supplied phone width; balance increases only on larger landscapes.
 * No cropped names, no fixed number of text lines, and a one-column accessible fallback. */
@Composable internal fun ShelfCatalogGrid(rows:List<ShelfRow>,l:ZylodLanguage,open:(ShelfRow)->Unit){
 BoxWithConstraints(Modifier.fillMaxWidth().testTag("saved-catalog-grid")){
    val scale=androidx.compose.ui.platform.LocalDensity.current.fontScale
    val cols=when{maxWidth<270.dp||scale>=1.6f->1;maxWidth>=650.dp->3;else->2}
    Column(verticalArrangement=Arrangement.spacedBy(8.dp)){rows.chunked(cols).forEachIndexed{line,chunk->
       Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
           chunk.forEachIndexed{i,row->Box(Modifier.weight(1f)){row.product?.let{ShelfCatalogTile(it,l,"saved-shelf-row-"+(line*cols+i)){open(row)}}}}
           repeat(cols-chunk.size){Spacer(Modifier.weight(1f))}
       }
    }}
 }
}
@Composable internal fun SavedProductHero(p:ShelfProduct,l:ZylodLanguage,onRemove:()->Unit){
 Column(Modifier.fillMaxWidth().testTag("saved-detail-card"),verticalArrangement=Arrangement.spacedBy(6.dp)){
    Box{ListingImage(p.image,p.name,Modifier.fillMaxWidth().aspectRatio(1.87f),"hero-image-"+p.productId)
        Surface(Modifier.align(Alignment.TopEnd).padding(4.dp),shape=RoundedCornerShape(24.dp)){
            IconButton(onClick=onRemove,modifier=Modifier.size(48.dp).testTag("saved-hero-remove")){
                Icon(ZylodIcons.glyph("Favorite"),l.choose("তালিকা থেকে সরানোর পর্যালোচনা","Review removal from shelf"),tint=MaterialTheme.colorScheme.primary)}}}
    Text(productTitle(p,l),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
    Text(shelfQuote(p,l),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary)
    p.moq?.let{Text(l.choose("ন্যূনতম ","MOQ ")+decimals(it,l)+" "+nativeShelfUnit(p,l),style=MaterialTheme.typography.labelMedium)}
 }
}
