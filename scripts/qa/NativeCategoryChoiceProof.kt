import com.zylod.wholesale.ui.wishlist.*
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
import java.util.UUID

/** Disposable, signed-in local buyer only; no notifications are sent. */
fun main(args:Array<String>)=runBlocking{
 val path=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(path)&&File(path).canonicalPath==path)
 val actors=Json.parseToJsonElement(File(path).readText()).jsonObject
 fun service(k:String)=reviewedOwnerWire("http://127.0.0.1:3395",actors.getValue(k).jsonPrimitive.content){true}.create(SavedShelfApi::class.java)
 val a=service("owner");val other=service("other")
 suspend fun current()=a.one("categories","follow-woven").body()!!.data
 val f=FrozenNotice.review(current())!!;check(f.valid()&&f.request.revision==2 && !f.request.expectedEnabled && f.request.value)
 check(a.noticeOriginal("follow-woven",f.key).code()==404)
 val first=a.notice(f.key,f.request);check(first.code()==201&&f.matches(first.body()!!.data))
 val g=FrozenNotice.review(current())!!;check(g.request.revision==3 && g.request.expectedEnabled && !g.request.value)
 check(a.notice(g.key,g.request).code()==201);check(a.notice(UUID.randomUUID().toString(),f.request).code()==409)
 val original=a.noticeOriginal("follow-woven",f.key).body()!!.data
 check(f.matches(original)&&original.newRevision==3&&!original.notificationSent&&!original.providerEnrolled)
 check(current().row.notifyRevision==4&&current().row.notifyOnNew==false)
 check(other.noticeOriginal("follow-woven",f.key).code()==404)
 println("PASS actual native Retrofit: current off/revision 2 → reviewed on/revision 3 → reviewed off/revision 4; stale reversal denied, original reads revision 3 only for owner without sending any notification.")
}
