package com.zylod.wholesale.ui.wishlist

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.ui.theme.*

@Composable internal fun WorksheetPanel(s:WorksheetState,vm:ShelfWorksheetViewModel,rows:List<ShelfRow>,hasMore:Boolean,loadingRows:Boolean,more:()->Unit,
    confirming:Boolean,setConfirm:(Boolean)->Unit,close:()->Unit){
 val l=LocalZylodLanguage.current;val t=l::choose;fun n(v:Double?)=v?.let(::moveDecimal)?.let(l::digits)?:t("অজানা","Unknown")
 var start by remember(s.owner){mutableIntStateOf(0)};var discard by remember(s.frozen?.key){mutableStateOf(false)}
 val f=s.frozen;val result=s.reply;val source=s.source
 Text(t("পছন্দের পণ্য একসঙ্গে কার্টে","Add selected wishlist items to cart"),Modifier.testTag("worksheet-title"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
 if(s.reading)LinearProgressIndicator(Modifier.fillMaxWidth())
 if(s.problem!=null)Text(when(s.problem){
    "changed"->t("সেই সংরক্ষণ আর নেই বা বদলেছে। নতুন রেকর্ড নিজে থেকে বেছে নেওয়া হবে না।","That saved row changed or is gone. A replacement was not selected.")
    "unavailable"->t("এই পণ্যের বর্তমান বিক্রয় বা মুদ্রার শর্ত অনুপলভ্য।","This listing or currency is unavailable.")
    "maximum"->t("একবারে সর্বোচ্চ ৫০টি আলাদা সংরক্ষণ।","Review up to 50 distinct saves at once.")
    "storage"->t("আগের সিদ্ধান্ত নিরাপদে রাখা বা পড়া যায়নি। নতুন করে পাঠাবেন না।","Could not safely store or read the original decision. Do not start another submission.")
    else->t("বর্তমান তথ্য যাচাই করা যায়নি। কার্টে যোগ হয়েছে ধরে নেবেন না।","Could not verify the record. Do not assume anything was added.")
 },color=MaterialTheme.colorScheme.error)
 if(f!=null){
    if(result!=null){
        Text(t("মূল কার্ট রসিদ","Original cart receipt"),Modifier.testTag("worksheet-original"),fontWeight=FontWeight.Bold)
        Text(t("রসিদ: ","Receipt: ")+result.filingReceipt.id)
        result.results.zip(f.items).forEachIndexed{i,(r,item)->OutlinedCard(Modifier.fillMaxWidth().testTag("worksheet-result-"+i)){Column(Modifier.padding(12.dp)){
            Text(item.name,fontWeight=FontWeight.Bold);item.sku?.let{Text("SKU: "+it)}
            Text(when(r.status){"added"->t("যোগ হয়েছে: ","Added: ")+n(r.quantity);"merged"->t("আগে ছিল: ","Previously: ")+n(r.previousQuantity)+t(" · পরে মোট: "," · resulting quantity: ")+n(r.quantity)
                else->t("যোগ হয়নি","Not added")})
            if(r.status=="rejected")Text(if(r.details?.get("field")?.toString()=="\"savedSelection\"")t("মূল সংরক্ষণ বদলে গেছে।","The exact saved row changed.")else t("বর্তমান পণ্য, বিকল্প, মজুদ বা দরের শর্ত মেলেনি।","The item, option, stock or price did not meet the current terms."))
            r.cartItemId?.let{Text(t("কার্টের রেকর্ড: ","Cart record: ")+it,style=MaterialTheme.typography.bodySmall)}
        }}}
        Text(t("এটি তখনকার কার্ট পরিবর্তনের রসিদ, এখনকার কার্ট বা অর্ডারের রসিদ নয়।","This records the original cart change, not the current cart or a placed order."))
    }else{
        Text(if(s.absent)t("একই সিদ্ধান্তের কোনো রসিদ এখনও পাওয়া যায়নি।","No original receipt was found for the exact decision.")else t("আগের অনুরোধের ফল নিশ্চিত নয়।","The previous submission has not been confirmed."),Modifier.testTag("worksheet-interrupted"))
        OutlinedButton(onClick={vm.recover()},enabled=!s.reading){Text(t("শুধু মূল রসিদ পড়ুন","Read original receipt only"))}
        if(s.absent){Text(t("আবার পাঠালে ঠিক একই পণ্য, পরিমাণ ও মূল অনুরোধের চাবি ব্যবহার হবে।","An explicit retry uses exactly the same items, quantities and original key."))
            if(discard){TextButton(onClick={vm.finish();close()}){Text(t("আর পাঠাব না, নতুন করে পর্যালোচনা করব","Stop this request and begin a new review"))}}
            else TextButton(onClick={discard=true}){Text(t("এই সিদ্ধান্ত বাতিল","Discard this local decision"))}}
    }
 }else if(source!=null){
    val p=source.product;val choice=source.line(s.owner.orEmpty(),s.variant,s.qty)
    Text(p.name,Modifier.testTag("worksheet-item"),fontWeight=FontWeight.Bold);p.sku?.let{Text("SKU: "+it)}
    Text(t("ক্রয় একক: ","Purchasing unit: ")+shelfPurchaseLabel(p.unit,null,p.bundleSize,l)+t(" · সর্বনিম্ন: "," · minimum: ")+n(p.moq))
    Text(t("পণ্যের মজুদ: ","Listing stock: ")+n(p.stockQuantity)+(p.maxOrderQty?.let{t(" · সর্বোচ্চ: "," · maximum: ")+n(it)}?:""))
    if(p.requiresVariant){Text(t("নির্দিষ্ট বিকল্প বেছে নিন","Choose an exact option"),fontWeight=FontWeight.Bold)
        p.buyingOptions.forEachIndexed{i,o->OutlinedButton(onClick={vm.option(o.id)},enabled=o.reviewedItem!=null,modifier=Modifier.fillMaxWidth().testTag("worksheet-option-"+i)){
            Text((if(s.variant==o.id)"✓ "else "")+listOfNotNull(o.variantName,o.variantValue,o.sku).joinToString(" · ")+t(" · মজুদ "," · stock ")+n(minOf(o.stockQuantity,p.stockQuantity)))}}
    }
    OutlinedTextField(s.qty,vm::quantity,Modifier.fillMaxWidth().testTag("worksheet-quantity"),label={Text(t("কার্টে যোগ করার পরিমাণ","Quantity to add"))},singleLine=true,
        keyboardOptions=androidx.compose.foundation.text.KeyboardOptions(keyboardType=androidx.compose.ui.text.input.KeyboardType.Decimal))
    if(choice!=null){Text(t("প্রতি ক্রয় একক: ৳","Per purchase unit: ৳")+n(choice.expectedUnitPrice))
        Text(t("এই নির্বাচনের পণ্য মূল্য: ৳","Goods for this selection: ৳")+l.digits(shelfGoods(choice.expectedUnitPrice,choice.quantity).toPlainString()),Modifier.testTag("worksheet-current-quote"),fontWeight=FontWeight.Bold)}
    else Text(t("বিকল্প ও বৈধ পরিমাণ দিন। মজুদ, সর্বনিম্ন পরিমাণ বা এককের শর্ত না মিললে যোগ করা যাবে না।","Choose the option and a valid quantity. Unsupported stock, minimum or unit terms cannot be submitted."))
    TextButton(onClick=vm::cancelSource){Text(t("পণ্য বাছাইয়ে ফিরুন","Back to saved items"))}
 }else{
    if(confirming)Text(t("চূড়ান্ত নির্বাচন পর্যালোচনা","Review final selection"),Modifier.testTag("worksheet-final"),fontWeight=FontWeight.Bold)
    if(s.lines.isNotEmpty()){
       s.lines.forEachIndexed{i,line->OutlinedCard(Modifier.fillMaxWidth().testTag("worksheet-line-"+i)){Column(Modifier.padding(12.dp)){
           Text(line.name,fontWeight=FontWeight.Bold);line.sku?.let{Text("SKU: "+it)}
           Text(n(line.quantity)+" × ৳"+n(line.expectedUnitPrice)+" = ৳"+l.digits(shelfGoods(line.expectedUnitPrice,line.quantity).toPlainString()))
           Text(shelfPurchaseLabel(line.baseUnit,line.unit,line.pack,l));if(!confirming)TextButton(onClick={vm.removeLine(line.wishlistItemId)}){Text(t("নির্বাচন থেকে বাদ","Remove from worksheet"))}
       }}}
       Text(t("পরিবহন বাদে নির্বাচিত পণ্যের মূল্য। আগে থাকা কার্টের পরিমাণ ও স্তরভিত্তিক দর আলাদা হতে পারে। প্রতিটি ফল পৃথক দেখানো হবে। অর্ডার হবে না।","Selection prices exclude freight. Existing cart quantities and merged tier prices can differ. Each outcome is shown separately. No order is placed."))
    }
    if(confirming)TextButton(onClick={setConfirm(false)}){Text(t("নির্বাচন সম্পাদনা","Edit selection"))}
    else{
       Text(t("তালিকা থেকে পণ্য বেছে নিন","Choose a saved listing"),fontWeight=FontWeight.Bold)
       rows.drop(start).take(12).forEach{row->val p=row.product;val name=p?.name?:t("প্রকাশিত নেই","Not published")
           OutlinedButton(onClick={vm.choose(row)},enabled=p?.publication=="published"&&!s.reading,modifier=Modifier.fillMaxWidth().testTag("worksheet-choose-"+row.id)){Text(name)}}
       Row(verticalAlignment=Alignment.CenterVertically){if(start>0)TextButton(onClick={start=(start-12).coerceAtLeast(0)}){Text(t("আগের","Previous"))}
           if(start+12<rows.size)TextButton(onClick={start+=12}){Text(t("পরের","Next"))}
           else if(hasMore)TextButton(onClick=more,enabled=!loadingRows){Text(t("আরও সংরক্ষণ পড়ুন","Read more saves"))}}
       if(s.last)OutlinedButton(onClick={vm.recover(true)},enabled=!s.reading){Text(t("আগের রসিদ দেখুন","Read prior receipt"))}
    }
 }
}
