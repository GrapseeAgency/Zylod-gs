import com.zylod.wholesale.data.api.isolatedEditWire
import com.zylod.wholesale.ui.seller.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(f.canonicalPath==f.path&&Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f.path))
 val actors=Json.parseToJsonElement(f.readText()).jsonObject
 fun api(who:String)=isolatedEditWire("http://127.0.0.1:3450",actors.getValue(who).jsonPrimitive.content){true}.create(SellerListingsApi::class.java)
 val a=api("merchant");val id=Json.parseToJsonElement(File(f.parentFile,"listing-visibility.json").readText()).jsonObject.word("id")!!
 val first=a.rows(limit=7).body()!!.data;check(first.ok("merchant","all","")&&first.next!=null&&first.total>50);val ids=first.rows.map{it.id}.toMutableList();var cursor=first.next
 while(cursor!=null){val x=a.rows(limit=7,after=cursor).body()!!.data;check(x.ok("merchant","all","")&&x.total==first.total&&x.rows.none{it.id in ids});ids.addAll(x.rows.map{it.id});cursor=x.next}
 check(ids.size==first.total&&a.exact("other-only").code()==404&&api("owner").rows().code()==403)
 val unknown=a.rows(state="unrecorded").body()!!.data;check(unknown.ok("merchant","unrecorded","")&&unknown.rows.none{it.moderation=="rejected"})
 val selected=a.exact(id).body()!!.data;check(selected.ok("merchant","all","",id));val row=selected.rows.single()
 val request=VisibleIntent(id,!row.isActive);val plan=a.preview(request).body()!!.data;check(plan.ok("merchant",selected.supplier,row,request))
 val key=VisibleKey.from(plan);check(a.original(key.key).code()==404&&a.exact(id).body()!!.data.rows.single()==row)
 val r=a.file(key.key,VisibleFile(id,plan.targetActive,plan.reviewRevision));check(r.code()==201&&key.matches(r.body()!!.data));val changed=a.exact(id).body()!!.data.rows.single()
 check(changed.isActive!=row.isActive&&changed.declaredStock==row.declaredStock&&changed.isApproved==row.isApproved&&changed.moderation==row.moderation)
 val back=VisibleIntent(id,row.isActive);val p2=a.preview(back).body()!!.data;check(p2.ok("merchant",selected.supplier,changed,back));val k2=VisibleKey.from(p2);check(a.file(k2.key,VisibleFile(id,back.targetActive,p2.reviewRevision)).code()==201)
 check(key.matches(a.original(key.key).body()!!.data)&&a.exact(id).body()!!.data.rows.single().isActive==row.isActive)
 println("PASS native traversed entire owner register, real moderation vs no record, only confirmed exact listing visibility changed, retained original after reversal with unchanged stock/approval.")
}
