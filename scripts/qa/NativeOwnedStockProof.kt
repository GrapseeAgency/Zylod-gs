import com.zylod.wholesale.data.api.isolatedEditWire
import com.zylod.wholesale.ui.seller.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
import java.util.UUID
fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(f.canonicalPath==f.path&&Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f.path))
 val actors=Json.parseToJsonElement(f.readText()).jsonObject
 fun api(n:String)=isolatedEditWire("http://127.0.0.1:3458",actors.getValue(n).jsonPrimitive.content){true}.create(OwnedStockApi::class.java)
 val a=api("merchant");val page=a.window("all",null,7).body()!!.data;check(page.valid("merchant",null,"all","")&&page.totalMatching>50)
 val seen=page.rows.map{it.id()}.toMutableSet();var next=page.next;while(next!=null){val x=a.window("all",null,7,next).body()!!.data;check(x.valid("merchant",page.supplierProfileId,"all","")&&x.rows.all{seen.add(it.id())});next=x.next};check(seen.size==page.totalMatching)
 val x=a.window("all","নীল_%_").body()!!.data;check(x.valid("merchant",page.supplierProfileId,"all","নীল_%_")&&x.rows.single().variantId=="indigo")
 val t=StockTarget("blue","indigo");val before=a.exact(t.productId,t.variantId).body()!!.data;check(before.valid("merchant",page.supplierProfileId,t)&&before.row.reservedQuantity==null&&before.row.physicalOnHand==null)
 check(a.exact("blue",null).code()==409&&api("owner").window("all",null).code()==403)
 val unknown=a.exact("split","split-A").body()!!.data;check(unknown.valid("merchant",page.supplierProfileId,StockTarget("split","split-A"))&&unknown.row.catalogQuantity==null)
 val b=RestockIntent(t.productId,t.variantId,"১.২৫","Synthetic returned sample stock count");val p=a.preview(b).body()!!.data;check(p.valid(before,b))
 val k=RestockKey.from(p);check(k.valid()&&a.receipt(k.key).code()==404)
 val body=RestockFile(b.productId,b.variantId,b.quantity,b.reason,p.reviewRevision);val filed=a.file(k.key,body);check(filed.code()==201&&k.matches(filed.body()!!.data))
 val after=a.exact(t.productId,t.variantId).body()!!.data;check(after.valid("merchant",page.supplierProfileId,t)&&after.row.catalogQuantity==p.after&&after.warehouse.status!="current"&&after.warehouse.locations.none{it.currentQuantity!=null})
 check(a.file(UUID.randomUUID().toString(),body).code()==409&&k.matches(a.receipt(k.key).body()!!.data))
 val log=a.events(t.productId,t.variantId).body()!!.data;check(log.valid("merchant",page.supplierProfileId,t)&&log.rows.any{it.reason==b.reason&&it.before==p.before&&it.after==p.after})
 println("PASS full synthetic inventory, literal Bengali option lookup, sibling-safe fractional restock, exact original/reason and stale warehouse counts not current. Uncertain aggregate, reservations and physical on-hand never inferred.")
}
