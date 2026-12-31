package com.zylod.wholesale.ui.delivery

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Path
import java.time.Instant

private val key=Regex("[A-Za-z0-9_-]{1,128}")
internal data class ShipmentRoute(val order:String,val shipment:String?=null){
 fun query()="orderId="+order+(shipment?.let{"&subOrderId="+it}?:"")
 companion object{
  fun parse(raw:String):ShipmentRoute?{
    val s=raw.trim().removePrefix("?");if(key.matches(s))return ShipmentRoute(s)
    val pairs=s.split('&').map{part->val xs=part.split('=',limit=2);if(xs.size!=2||!key.matches(xs[1]))return null;xs[0] to xs[1]}
    if(pairs.any{it.first !in setOf("orderId","id","subOrderId","shipmentId")})return null
    val os=pairs.filter{it.first=="orderId"||it.first=="id"};val ss=pairs.filter{it.first=="subOrderId"||it.first=="shipmentId"}
    return if(os.size==1&&ss.size<=1)ShipmentRoute(os.single().second,ss.singleOrNull()?.second)else null
  }
 }
}
@Serializable internal data class ShipmentReadEnvelope(val success:Boolean,val data:ShipmentReadOrder?=null)
@Serializable internal data class ShipmentReadOrder(val id:String,val orderNumber:String,val buyerId:String,val paymentStatus:String?,
 val subOrders:List<ShipmentReadLeg>)
@Serializable internal data class ShipmentReadLeg(val id:String,val orderId:String,val status:String?,val supplier:ShipmentReadSeller?=null,
 val trackingNumber:String?=null,val estimatedDelivery:String?=null,val receiptConfirmed:Boolean?=null,val receiptConfirmedAt:String?=null,
 val tracking:List<ShipmentScan>,val items:List<ShipmentArticle> = emptyList())
@Serializable internal data class ShipmentArticle(val id:String,val productId:String,val quantity:Double,val pickingIdentity:ShipmentArticleIdentity?=null,val product:ShipmentCatalogArticle?=null)
@Serializable internal data class ShipmentCatalogArticle(val id:String,val thumbnailUrl:String?=null)
/** Current public catalogue artwork is illustrative, not a photo of the received goods.
 * Do not contact a different host, use an embedded credential or substitute a sibling. */
internal fun ShipmentArticle.catalogImage(origin:String?):String?=runCatching{
 val p=product?.takeIf{it.id==productId}?:return null
 val raw=p.thumbnailUrl?.trim()?.takeIf{it.isNotEmpty()&&it.none(Char::isISOControl)}?:return null
 val base=java.net.URI(origin?.trimEnd('/')?.plus("/")?:return null)
 val resolved=base.resolve(raw).normalize()
 fun port(u:java.net.URI)=if(u.port>=0)u.port else if(u.scheme.equals("https",true))443 else 80
 if(base.host==null||resolved.host==null||!base.scheme.equals(resolved.scheme,true)||!base.host.equals(resolved.host,true)||port(base)!=port(resolved)||
    resolved.scheme !in setOf("http","https")||resolved.rawUserInfo!=null||resolved.rawFragment!=null||resolved.rawPath?.startsWith("/api/")==true)return null
 resolved.toASCIIString()
}.getOrNull()
@Serializable internal data class ShipmentArticleIdentity(val productName:String?=null,val recordedSku:String?=null,val evidence:String?=null)
internal fun ShipmentArticle.archiveName()=pickingIdentity?.takeIf{it.evidence=="order_time"}?.productName?.takeIf{it.isNotBlank()}?:productId
@Serializable internal data class ShipmentReadSeller(val companyName:String?=null)
@Serializable internal data class ShipmentScan(val id:String,val status:String,val location:String?=null,val note:String?=null,val trackedAt:String)
@Serializable internal data class ShipmentLive(val live:Boolean,val trackingStatus:String,val observedAt:String,val orderNumber:String,
 val positionSubOrderId:String?=null,val legs:List<LiveLeg> = emptyList(),val destination:LivePlace?=null,val routing:LiveRoute?=null)
@Serializable internal data class LiveLeg(val subOrderId:String,val assignmentId:String,val assignedAt:String,val status:String,
 val positionState:String,val latestPing:LivePing?=null)
@Serializable internal data class LivePing(val lat:Double,val lng:Double,val recordedAt:String,val accuracy:Double?=null)
@Serializable internal data class LivePlace(val lat:Double,val lng:Double)
@Serializable internal data class LiveRoute(val distanceM:Double?=null,val durationS:Double?=null,val provider:String?=null)
internal interface ShipmentReadApi{
 @GET("api/orders/{id}")suspend fun order(@Path("id") id:String):Response<ShipmentReadEnvelope>
 @GET("api/delivery/orders/{id}/live")suspend fun live(@Path("id") id:String):Response<ShipmentLive>
}
internal fun whenMs(s:String?):Long?=s?.let{runCatching{Instant.parse(it).toEpochMilli()}.getOrNull()}
internal fun ShipmentReadOrder.belongs(id:String,buyer:String):Boolean=this.id==id&&buyerId==buyer&&key.matches(id)&&orderNumber.isNotBlank()&&subOrders.map{it.id}.distinct().size==subOrders.size&&
 subOrders.all{s->key.matches(s.id)&&s.orderId==id&&s.tracking.distinctBy{it.id}.size==s.tracking.size&&s.tracking.all{it.id.isNotBlank()&&it.status!="gps_ping"&&it.status.isNotBlank()&&whenMs(it.trackedAt)!=null}}
internal enum class PositionKind{INACTIVE,WAITING,STALE,FRESH,UNAVAILABLE}
internal data class PositionEvidence(val kind:PositionKind,val ping:LivePing?=null,val destination:LivePlace?=null,val route:LiveRoute?=null)
private fun coordinate(a:Double,b:Double)=a.isFinite()&&a in -90.0..90.0&&b.isFinite()&&b in -180.0..180.0
private val terminal=setOf("delivered","returned","cancelled")
/** Do not borrow another leg's position, ETAs, driver contact or buyer's current address.
 * Effective age uses server-observed time plus monotonic elapsed time since the read. */
internal fun ShipmentReadOrder.position(leg:ShipmentReadLeg,report:ShipmentLive?,elapsed:Long):PositionEvidence{
 val na=PositionEvidence(PositionKind.UNAVAILABLE);val idle=PositionEvidence(PositionKind.INACTIVE);val waiting=PositionEvidence(PositionKind.WAITING)
 if(subOrders.none{it==leg})return na
 if(leg.status in terminal)return idle
 val r=report?:return na;if(r.orderNumber!=orderNumber||elapsed<0)return na
 val observed=whenMs(r.observedAt)?:return na
 if(!r.live)return if(r.trackingStatus=="inactive"&&r.legs.isEmpty())idle else na
 if(r.legs.any{row->row.subOrderId !in subOrders.map{it.id}||row.assignmentId.isBlank()}||r.legs.distinctBy{it.subOrderId}.size!=r.legs.size)return na
 val l=r.legs.singleOrNull{it.subOrderId==leg.id}?:return idle
 if(l.status!=leg.status)return na
 val p=l.latestPing?:return if(l.positionState=="waiting_for_position")waiting else na
 val time=whenMs(p.recordedAt)?:return na;val start=whenMs(l.assignedAt)?:return na
 if(!coordinate(p.lat,p.lng)||start>time||time>observed||p.accuracy?.let{!it.isFinite()||it<0}==true)return na
 if(l.positionState !in setOf("fresh","stale"))return na
 val fresh=l.positionState=="fresh"&&observed-time<=300_000&&elapsed<=300_000-(observed-time)
 val destination=r.destination?.takeIf{coordinate(it.lat,it.lng)}
 val route=r.routing?.takeIf{fresh&&destination!=null&&r.positionSubOrderId==leg.id&&!it.provider.isNullOrBlank()&&
    it.distanceM?.let{n->n.isFinite()&&n>=0}==true&&it.durationS?.let{n->n.isFinite()&&n>=0}==true}
 return PositionEvidence(if(fresh)PositionKind.FRESH else PositionKind.STALE,p,destination,route)
}
internal fun ShipmentReadLeg.scans()=tracking.sortedWith(compareByDescending<ShipmentScan>{whenMs(it.trackedAt)}.thenBy{it.id})
internal fun ShipmentReadLeg.historicalReceipt()=receiptConfirmed==true&&whenMs(receiptConfirmedAt)!=null
