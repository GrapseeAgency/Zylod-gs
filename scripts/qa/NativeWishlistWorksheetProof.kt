import com.zylod.wholesale.ui.wishlist.*
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
import java.util.UUID

/** Each invocation requires its own disposable checked fixture. No live cart, payment or order. */
fun main(args:Array<String>)=runBlocking{
 val path=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(path)&&File(path).canonicalPath==path)
 val dir=File(path).parentFile;val db=File(dir,"fixture.sqlite");require(db.isFile)
 val actors=Json.parseToJsonElement(File(path).readText()).jsonObject
 fun client(k:String)=reviewedOwnerWire("http://127.0.0.1:3395",actors.getValue(k).jsonPrimitive.content){true}.create(WorksheetApi::class.java)
 fun fixture(script:String):String{
    val p=ProcessBuilder("python3","-c","import sqlite3,sys\nc=sqlite3.connect(sys.argv[1],timeout=10)\n"+script,db.canonicalPath).redirectErrorStream(true).start()
    val out=p.inputStream.bufferedReader().use{it.readText()};check(p.waitFor()==0){out.takeLast(200)};return out.trim()
 }
 fixture("c.execute(\"INSERT INTO wishlists(id,buyerId,productId,createdAt) VALUES ('native-blue','owner','blue',CURRENT_TIMESTAMP)\");c.commit()")
 val a=client("owner");val other=client("other")
 suspend fun read(id:String)=a.source(id).body()!!.data.single()
 val blue=read("native-blue");check(blue.line("owner",null,"১.৫")==null)
 val b=blue.line("owner","indigo","১.৫০")!!;check(b.expectedUnitPrice==74.55&&shelfGoods(b.expectedUnitPrice,b.quantity).toPlainString()=="111.83")
 check(blue.line("other","indigo","1.5")==null&&blue.line("owner","missing","1.5")==null&&blue.line("owner","indigo","1.499")==null)
 val plain=read("new-plain-save").line("owner",null,"1.5")!!;check(plain.expectedUnitPrice==70.15)
 val draft=FrozenSheet.from("owner",listOf(b,plain))!!;check(FrozenSheet.from("owner",listOf(b,b))==null)
 check(other.source("native-blue").body()!!.data.isEmpty());check(a.submit(draft.key,SheetPayload(draft.items,true)).code()==409)
 // Replace the exact second saved row between review and explicit submission.
 fixture("assert c.execute(\"DELETE FROM wishlists WHERE id='new-plain-save' AND buyerId='owner' AND productId='plain'\").rowcount==1;c.execute(\"INSERT INTO wishlists(id,buyerId,productId,createdAt) VALUES ('native-readded','owner','plain',CURRENT_TIMESTAMP)\");c.commit()")
 val result=a.submit(draft.key,SheetPayload(draft.items,false)).body()!!;check(result.matches(draft,false))
 check(result.results[0].status=="merged" && result.results[0].quantity==3.0 && result.results[0].previousQuantity==1.5)
 check(result.results[1].status=="rejected"&&result.results[1].details?.get("field")?.jsonPrimitive?.content=="savedSelection")
 val original=a.submit(draft.key,SheetPayload(draft.items,true)).body()!!;check(original.matches(draft,true)&&original.results==result.results)
 check(!original.matches(draft.copy(items=draft.items.reversed()),true))
 check(other.submit(draft.key,SheetPayload(draft.items,true)).code()==409)
 check(fixture("print(c.execute(\"select sum(quantity) from cartItems where productId='blue' and variantId='indigo'\").fetchone()[0],c.execute('select count(*) from orders').fetchone()[0],c.execute('select count(*) from payments').fetchone()[0])")=="3.0 1 0")
 println("PASS native 121-03 actual owner worksheet: explicit 1.5 x 12-piece indigo at 74.55; single cart merge 1.5 to 3.0, replaced sibling refused; original two outcomes recover without adding again, no additional order/payment.")
}
