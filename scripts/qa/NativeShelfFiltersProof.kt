import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.search.*
import com.zylod.wholesale.ui.wishlist.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File

/** Verified back end only: a fresh synthetic database and no financial writes. */
fun main(args:Array<String>)=runBlocking {
 val p=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(p)&&File(p).canonicalPath==p)
 val accounts=Json.parseToJsonElement(File(p).readText()).jsonObject
 fun wire(k:String)=reviewedOwnerWire("http://127.0.0.1:3424",accounts.getValue(k).jsonPrimitive.content){true}
 val a=wire("owner").create(SavedShelfApi::class.java);val b=wire("other").create(SavedShelfApi::class.java)
 val first=a.facets("wishlist",null,null,limit=1).body()!!.data;check(first.valid("owner","wishlist","")&&first.totalMatching==2)
 val fnext=first.next!!;val second=a.facets("wishlist",null,fnext,limit=1).body()!!.data;check(first.rows.single().categoryId!=second.rows.single().categoryId)
 check(b.facets("wishlist",null,fnext,limit=1).code()==400)
 val literal=a.list("products",20,null,"INDIGO_%_120","fiber").body()!!.data;check(literal.valid("owner","products","INDIGO_%_120","fiber")&&literal.rows.single().product!!.let{it.productId=="blue"&&it.category?.name=="তন্তু"})
 check(literal.rows.single().id=="fresh-blue-membership");check(a.list("products",20,null,"বিশেষ_চিহ্ন%","fiber").body()!!.data.rows.single().product!!.productId=="deep-00")
 val h=wire("owner").create(PrivateHistoryApi::class.java)
 val w=h.views(1,period="today",anchor="2026-06-14").body()!!;check(w.meta.window!!.valid("today","2026-06-14")&&w.meta.totalMatching==2&&w.data.single().savedMembershipId=="fresh-blue-membership")
 val next=h.views(1,w.meta.next,period="today",anchor="2026-06-14").body()!!;check(next.data.single().id=="june14-a")
 check(h.views(20,period="yesterday",anchor="2026-06-14").body()!!.let{it.meta.window!!.valid("yesterday","2026-06-14")&&it.meta.totalMatching==1})
 check(h.views(20,period="this_week",anchor="2026-06-15").body()!!.let{it.meta.window!!.valid("this_week","2026-06-15")&&it.meta.totalMatching==3})
 check(h.views(1,w.meta.next,period="yesterday",anchor="2026-06-14").code()==400)
 val selected=h.views(null,id="june14-b").body()!!.data.single();check(selected.valid("june14-b")&&selected.savedMembershipId=="fresh-blue-membership"&&selected.product.purchaseTerms?.min==74.55)
 println("PASS native source-wide shelf filters: two retained categories; exact literal percent/underscore option SKU and Bangla name; owner cursor isolated. Real Dhaka Sunday-week/today/yesterday bounds and exact re-added favorite identity preserved, no writes.")
}
