import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.wishlist.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File

/** Actual native owner-bound transport against a brand new local SQLite, never a live order. */
fun main(args:Array<String>)=runBlocking{
 val path=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(path)&&File(path).canonicalPath==path)
 val actors=Json.parseToJsonElement(File(path).readText()).jsonObject
 fun client(k:String)=reviewedOwnerWire("http://127.0.0.1:3395",actors.getValue(k).jsonPrimitive.content){true}.create(SavedMoveWire::class.java)
 val a=client("owner");val other=client("other")
 val row="save-plain";val review=a.reviewMove(row,SavedMoveBody("preview")).let{check(it.isSuccessful){"preview "+it.code()};it.body()!!.data!!}
 check(review.savedItemId==row && review.requestedQuantity==1.5 && review.authorizable())
 check(a.originalMove(row,review.reviewKey!!).code()==404);check(a.reviewMove("save-usd",SavedMoveBody("preview")).body()!!.data!!.ready==false)
 val accepted=a.confirmMove(row,SavedMoveBody("confirm",savedMoveQuantity("১.৫০"),review.reviewKey)).body()!!.data!!
 check(accepted.verifies(review));val original=a.originalMove(row,review.reviewKey).body()!!
 check(original.verifies("owner",review)&&original.data==accepted);check(other.originalMove(row,review.reviewKey).code()==404)
 check(a.originalMove(row,"f".repeat(64)).code()==409)
 check(a.originalMove(row,review.reviewKey).body()==original)
 println("PASS exact native Retrofit: absent quantity used saved 1.5; foreign list could not move; one deliberate transfer; repeated GET returned identical owner/row/terms receipt, different key 409 and other owner 404.")
}
