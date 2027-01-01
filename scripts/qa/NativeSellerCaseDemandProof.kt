import com.zylod.wholesale.data.api.isolatedEditWire
import com.zylod.wholesale.ui.seller.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(f.canonicalPath==f.path&&Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f.path)&&File(f.parentFile,"fulfill-ui.json").isFile)
 val tokens=Json.parseToJsonElement(f.readText()).jsonObject;fun wire(k:String)=isolatedEditWire("http://127.0.0.1:3490",tokens.getValue(k).jsonPrimitive.content){true}
 val a=wire("merchant").create(ShipmentDeskApi::class.java);val o="merchant";val ref=ShipmentRef("ui-order-360","ui-shipment-360");val shop=wire(o).create(SellerShipmentsApi::class.java).selected(ref.shipmentId,ref.orderId).body()!!.data.supplierProfileId
 val seen=mutableListOf<ShipmentCase>();var cursor:String?=null
 do{val p=a.cases(ref.orderId,ref.shipmentId,3,cursor).body()!!.data;check(p.valid(o,shop,ref)&&p.totalMatching>3);seen.addAll(p.rows);cursor=p.next}while(cursor!=null)
 check(seen.distinctBy{it.kind to it.id}.size==seen.size&&seen.none{it.id=="other-notice-360"})
 val ticket=seen.single{it.openAs=="seller_ticket"};val detail=a.ticket(ticket.id).body()!!.data;check(detail.valid(shop,ref,ticket)&&detail.description=="Synthetic shop information")
 val notice=seen.first{it.openAs=="own_notification"};check(a.openNotice(notice.id).body()!!.data.valid(ref,notice));check(a.openNotice("other-notice-360").code()==404)
 val list=a.requests(1,20,"Native cotton demand").body()!!;check(list.valid(shop,1)&&list.data.single().id=="native-market-demand-137")
 val request=a.request(list.data.single().id).body()!!.data;check(request.valid(shop,"native-market-demand-137")&&request.quantity==1.5&&request.unit=="dozen"&&request.items.single().quantity==1.5&&request.myQuote?.totalPrice==112.5&&request.convertedFulfillment?.target()==null)
 println("PASS real seller case pagination, exact own private ticket, one explicitly opened own notice; other recipient refused. Separate wholesale RFQ with 1.5 dozen and seller offer 112.50 is not a converted shipment.")
}
