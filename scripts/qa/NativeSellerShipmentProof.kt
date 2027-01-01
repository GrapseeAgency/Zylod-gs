import com.zylod.wholesale.data.api.isolatedEditWire
import com.zylod.wholesale.ui.seller.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
import java.util.UUID

fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(f.canonicalPath==f.path&&Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f.path)&&File(f.parentFile,"fulfill-ui.json").isFile)
 val actors=Json.parseToJsonElement(f.readText()).jsonObject
 fun api(w:String)=isolatedEditWire("http://127.0.0.1:3490",actors.getValue(w).jsonPrimitive.content){true}.create(SellerShipmentsApi::class.java)
 val a=api("merchant");val target=ShipmentRef("ui-order-320","ui-shipment-320")
 val page=a.page("all","নীল-১২-৩২০".replace("৩২০","320"),null).body()!!.data;check(page.valid("merchant",null,"all","নীল-১২-320",null)&&page.rows.single().ref()==target)
 val mixed=a.page("all",null,"mixed-parent-137",4).body()!!.data;check(mixed.valid("merchant",page.supplierProfileId,"all","","mixed-parent-137")&&mixed.totalMatching>4&&mixed.rows.none{it.shipmentId=="partner-shipment-137"})
 val other=a.selected("partner-shipment-137","mixed-parent-137");check(other.code()==404&&api("owner").selected(target.shipmentId,target.orderId).code()==403)
 val detail=a.selected(target.shipmentId,target.orderId).body()!!.data;check(detail.valid("merchant",page.supplierProfileId,target))
 val item=detail.row.lines!!.single();check(item.pickingIdentity?.variantSku=="নীল-১২-320"&&item.purchaseBasis?.bundleSize==12.0&&item.quantity==1.5&&detail.row.paymentGate=="unpaid_cod_recorded")
 val b=MilestoneIntent(target.orderId,target.shipmentId,"confirmed","Synthetic packing source selected")
 val preview=a.preview(b).body()!!.data;check(preview.valid(detail,b)&&a.selected(target.shipmentId,target.orderId).body()!!.data.row.status=="pending")
 val k=ShipmentOriginalKey.milestone(preview);check(a.milestoneOriginal(k.key).code()==404)
 val mb=milestoneBody(preview);check(a.milestone(k.key,mb).code()==201);val original=a.milestoneOriginal(k.key).body()!!.data;check(original.matches(k)&&a.milestone(UUID.randomUUID().toString(),mb).code()==409)
 val now=a.selected(target.shipmentId,target.orderId).body()!!.data;check(now.valid("merchant",page.supplierProfileId,target)&&now.row.status=="confirmed")
 val c=CancelIntent(target.orderId,target.shipmentId,"Synthetic prepacking cancellation");val v=a.cancelPreview(c).body()!!.data;check(v.valid(now,c)&&v.orderChargeReduction==128.03&&!v.refundIssued)
 val ck=ShipmentOriginalKey.cancel(v);check(a.cancelOriginal(ck.key).code()==404);check(a.cancel(ck.key,cancellationBody(v)).code()==201)
 check(a.cancelOriginal(ck.key).body()!!.data.matches(ck)&&a.milestoneOriginal(k.key).body()!!.data.matches(k));check(a.selected(target.shipmentId,target.orderId).body()!!.data.row.status=="cancelled")
 check(a.selected("ui-shipment-360","ui-order-360").body()!!.data.row.status=="pending")
 println("PASS native Retrofit against isolated Next production: exact own original 1.5 × 12-piece option; adjacent supplier/role denied; reviewed one seller milestone, one scoped prepack cancellation, durable distinct original receipts, correct charge reduction, no bank refund/acceptance/independent scan.")
}
