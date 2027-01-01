import com.zylod.wholesale.data.api.isolatedEditWire
import com.zylod.wholesale.ui.finance.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f.path)&&f.path==f.canonicalPath&&File(f.parentFile,"sales-138.json").isFile)
 val tokens=Json.parseToJsonElement(f.readText()).jsonObject
 fun api(name:String)=isolatedEditWire("http://127.0.0.1:3480",tokens.getValue(name).jsonPrimitive.content){true}.create(SupplierInsightsApi::class.java)
 val a=api("merchant");val custom=EarningsWindow("custom","2026-08-01","2026-08-01");val d=a.overview(custom.mode,custom.from,custom.to).body()!!.data
 check(d.valid("merchant",null,custom)&&d.period.from=="2026-08-01"&&d.daily.single()==DailyOrderCount("2026-08-01",4,5))
 check(d.orderCohort.placedOrders==4&&d.orderCohort.placedShipments==5&&d.funnel.confirmedOrders.value==3&&d.funnel.currentlyConfirmedOrInFulfillment==2)
 check(d.traffic.visitors==null&&d.funnel.views.value==null&&d.funnel.carts.value==null&&d.funnel.conversionRate==null&&d.bookedGoodsAndFreight.knownAmount==19.05&&d.bookedGoodsAndFreight.total==null)
 check(d.customers.uniqueCustomers==2&&d.customers.multipleOrdersWithinPeriod==1&&d.customers.purchasedBeforeRange==1&&!d.customers.personalDetailsReturned)
 val all=a.overview("all",null,null).body()!!.data;check(all.valid("merchant",d.supplierProfileId,EarningsWindow("all"))&&all.customers.purchasedBeforeRange==null)
 val e=EarningsWindow("custom","2020-03-01","2020-03-01");val zero=a.overview(e.mode,e.from,e.to).body()!!.data;check(zero.valid("merchant",d.supplierProfileId,e)&&zero.orderCohort.placedOrders==0&&zero.funnel.views.value==null&&zero.daily.single().placedShipments==0)
 check(api("owner").overview("all",null,null).code()==403&&!d.valid("merchant","another-shop",custom)&&!d.valid("merchant",null,custom.copy(to="2026-08-02")))
 println("PASS real Android Retrofit: four distinct orders vs five own shipments, 3 source-confirmed vs 2 currently progressing, private repeat cohort, partial BDT 19.05, actual zero-order day and unmeasured traffic/funnel never converted into zero or percentage.")
}
