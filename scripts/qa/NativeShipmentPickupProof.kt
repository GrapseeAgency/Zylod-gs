package com.zylod.wholesale.ui.delivery
import kotlinx.coroutines.runBlocking
fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val buyer=readln();val other=readln();val phase=readln();val key=readln();val secondKey=readln();val id=readln();val second=readln()
 val disabled=System.getenv("QA_DISABLED_ORIGIN")!!;check(Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(disabled));val off=pickupWire(disabled).create(PickupApi::class.java).directory(null,null,null).body()!!.data;check(off.valid(null)&&!off.enabled&&off.items.isEmpty());val public=pickupWire(base).create(PickupApi::class.java);val api=pickupWire(base,buyer).create(PickupApi::class.java);val wrong=pickupWire(base,other).create(PickupApi::class.java)
 val r=ShipmentRoute("order","a");val os=api.offers("order","a",null).body()!!.data;check(os.valid(r,null));check(wrong.offers("order","a",null).code()==404)
 if(phase=="initial"){
    var cursor:String?=null;val pts=mutableListOf<CollectionPoint>();do{val p=public.directory(null,"ঢাকা",cursor,2).body()!!.data;check(p.valid(cursor)&&p.enabled);pts+=p.items;cursor=p.nextCursor}while(cursor!=null)
    check(pts.distinctBy{it.id}.size==4);val one=pts.single{it.id==id};val two=pts.single{it.id==second}
    check(public.directory(one.name,one.district,null,50,one.supplier.id).body()!!.data.items.single{it.id==id}==one);check(one.coordinates==null&&one.capacity==null&&one.openingHours==null);check(two.coordinates==PickupCoordinates(23.81,90.41)&&two.capacity?.declaredDailyVisits==12&&two.openingHours?.weekly?.map{it.day}==listOf(2,7));check(os.capabilities.canSelect&&os.offers.size==2&&os.currentSelection==null)
    check(api.offers("order","sibling",null).body()!!.data.offers.isEmpty());check(api.original("order","a",key).code()==404)
    val o=os.offers.single{it.pointId==id};val v=o.terms("a",null);val posted=api.file("order",key,v);check(posted.code()==201);val f=posted.body()!!.data;check(f.matches(r,v)&&f.point.publicAddress=="Public counter 5")
    check(api.original("order","a",key).body()!!.data==f&&api.file("order",key,v).body()!!.data==f);check(api.file("order",key,os.offers.single{it.pointId==second}.terms("a",null)).code()==409)
    val next=os.offers.single{it.pointId==second}.terms("a",f.id);val changed=api.file("order",secondKey,next);check(changed.code()==201&&changed.body()!!.data.matches(r,next))
 }else{
    val first=api.original("order","a",key).body()!!.data;val last=api.original("order","a",secondKey).body()!!.data
    check(public.directory(first.point.name,first.point.district,null,50,first.point.supplier.id).body()!!.data.items.none{it.id==id});check(first.valid(r)&&first.point.publicAddress=="Public counter 5"&&last.replacesSelectionId==first.id);check(os.currentSelection==last&&!os.capabilities.canSelect)
    val h=api.history("order","a",limit=1).body()!!.data;val rest=api.history("order","a",c=h.nextCursor!!,limit=1).body()!!.data
    check(h.items.single()==last&&rest.items.single()==first&&rest.nextCursor==null);check(wrong.original("order","a",key).code()==404);check(api.original("order","sibling",key).code()==404)
 }
 println("Actual native 081 "+phase+": supplier-declared public points, exact separate shipment eligibility and immutable original buyer preference; no reserved freight, stock or appointment.")
};kotlin.system.exitProcess(0)}
