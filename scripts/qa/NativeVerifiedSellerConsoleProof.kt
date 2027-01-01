import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.seller.*
import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*

fun main(args:Array<String>)=runBlocking {
 val p=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(p)&&File(p).canonicalPath==p)
 val actors=Json.parseToJsonElement(File(p).readText()).jsonObject
 fun client(who:String)=reviewedOwnerWire("http://127.0.0.1:3407",actors.getValue(who).jsonPrimitive.content){true}.create(VerifiedConsoleApi::class.java)
 val mine=client("merchant");val neighbor=client("second-store")
 val o=mine.overview().body()!!.data;check(o.valid("merchant")&&o.today.bookedParentOrders==1&&o.today.bookedShipments==2&&o.today.bookedGoodsAndFreight.total==20.75&&o.chart.rows.size==7)
 check(o.openCustomerInquiries==2&&o.unansweredPublishedQuestions==1&&o.shipmentNotices.total==57&&o.shipmentNotices.unread==28&&!o.settlement.bankArrivalConfirmed&&!o.live.eventStreamConfirmed)
 val n=neighbor.overview().body()!!.data;check(n.valid("second-store")&&n.supplier.id!=o.supplier.id&&n.today.bookedGoodsAndFreight.total==80.0&&n.shipmentNotices.total==1)
 check(client("owner").overview().code()==403&&client("new-merchant").overview().code()==403)
 for((v,total) in listOf("alerts" to 55,"notices" to 57)){
   val first=mine.register(v,9).body()!!.data;check(first.valid("merchant",v,null)&&first.totalMatching==total)
   val next=first.next!!;check(neighbor.register(v,9,next).code()==400)
   // The service's existing seed removed one alert and one notice anchor before this independent reader.
   val all=first.rows.toMutableList();var cursor:String?=next
   while(cursor!=null){val part=mine.register(v,9,cursor).body()!!.data;check(part.valid("merchant",v,null)&&part.next!=cursor);cursor=part.next;all.addAll(part.rows)}
   check(all.size==total&&all.distinctBy{it.id}.size==total)
   val row=all.last();val one=mine.register(v,null,id=row.id).body()!!.data;check(one.valid("merchant",v,row.id)&&one.rows.single()==row)
   check(neighbor.register(v,null,id=row.id).code()==404)
   if(v=="alerts")check(all.any{it.stockQuantity==1.5&&it.bundleSize==12.0&&it.thresholdSource=="listing"})
 }
 check(mine.register("notices",null,id="general").code()==404&&mine.register("notices",null,id="other-notice").code()==404)
 check(mine.overview().body()!!.data.shipmentNotices.unread==28)
 println("PASS verified seller overview; Dhaka split order vs two shipments, separate booked/cash evidence, truthful unavailable rating and live stream. Both full owner-only notice/stock registers verified; passive reads do not mark notices or change commerce.")
}
