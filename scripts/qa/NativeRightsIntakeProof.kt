package com.zylod.wholesale.ui.account
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import java.util.UUID
fun main(args:Array<String>){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 fun api(t:String)=reviewedOwnerWire(base,t){true}.create(RightsReadApi::class.java)
 val weak=api(readln());val buyer=api(readln());val other=api(readln());val k="native-privacy-original-key-qa"
 val a=buyer.dashboard().body()!!.data;check(a.valid("b")&&a.reauthentication.recent);val c=RightsCommand("b","deletion",a.review,true)
 if(args.single()=="file"){
  check(!weak.dashboard().body()!!.data.reauthentication.recent&&weak.file(k,c).code()==403&&other.original(k).code()==404&&buyer.original(k).code()==404)
  check(a.review.obligationIndicators.isEmpty()&&buyer.file(k,c.copy(expected=a.review.copy(obligationIndicators=listOf("held_escrow")))).code()==409)
  val r=buyer.file(k,c);check(r.code()==201&&r.body()!!.data.valid("b",c));check(buyer.file(k,c).code()==200)
  val backup=RightsCommand("b","portability",a.review,true);val copy=buyer.file(UUID.randomUUID().toString(),backup);check(copy.body()!!.data.valid("b",backup)&&!copy.body()!!.data.exportGenerated)
 }else{
  val rec=weak.original(k).body()!!.data;check(rec.valid("b",c)&&other.original(k).code()==404);val id=rec.ticketId!!;val now=buyer.currentTicket(id).body()!!.data;check(now.userId=="b"&&now.id==id&&now.status=="closed"&&other.currentTicket(id).code()==404)
  val reviewed=buyer.page(rail="reviewed").body()!!.data;check(reviewed.valid("b","reviewed")&&reviewed.items.size==2&&reviewed.items.single{it.id==rec.id}.ticketId==id)
  val p1=buyer.page(rail="legacy").body()!!.data;val p2=buyer.page(rail="legacy",after=p1.nextCursor!!).body()!!.data;check(p1.valid("b","legacy")&&p2.valid("b","legacy")&&p1.items.size==20&&p2.items.size==3&&(p1.items+p2.items).map{it.id}.toSet().size==23)
  check(other.page(rail="legacy").body()!!.data.items.isEmpty());println("PASS native rights: fresh credential required to file, changed context refused, immutable deletion and portability requests, separately closed ticket not fulfillment, all 23 historical contacts reachable, unrelated account excluded.")
 }
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
