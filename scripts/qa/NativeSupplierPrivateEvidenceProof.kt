import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.seller.*
import java.io.File
import java.io.ByteArrayOutputStream
import java.awt.image.BufferedImage
import javax.imageio.ImageIO
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*

/** This proof uses only generated color pixels and a brand-new synthetic private document store. */
fun main(args:Array<String>)=runBlocking {
 val file=args.single();require(Regex("/tmp/zylod-seller-evidence-[A-Za-z0-9_-]+/actors[.]json").matches(file)&&File(file).canonicalPath==file)
 val actors=Json.parseToJsonElement(File(file).readText()).jsonObject
 fun client(who:String)=reviewedOwnerWire("http://127.0.0.1:3417",actors.getValue(who).jsonPrimitive.content){true}.create(SellerVerificationApi::class.java)
 val mer=client("merchant");val store=client("neighbor");val buyer=client("owner")
 check(buyer.read().code()==403&&client("unregistered").read().code()==403)
 val all=mer.read("trade_license",7).body()!!.data;check(all.valid("merchant","trade_license",null)&&all.totalMatching==31)
 var cursor=all.next;val records=all.rows.toMutableList();while(cursor!=null){val part=mer.read("trade_license",7,cursor).body()!!.data;check(part.valid("merchant","trade_license",null)&&cursor!=part.next);records.addAll(part.rows);cursor=part.next}
 check(records.distinctBy{it.id}.size==31&&records.last().id=="archive-00");check(store.read(id=records.first().id).code()==404)
 val current=store.read("bank_statement",20).body()!!.data;check(current.valid("neighbor","bank_statement",null)&&current.reviews.single().currentEvidence=="not_recorded"&&current.privateStorageAvailable)
 val image=BufferedImage(14,11,BufferedImage.TYPE_INT_RGB).apply{for(x in 0 until width)for(y in 0 until height)setRGB(x,y,0x387476)}
 val bytes=ByteArrayOutputStream().use{ImageIO.write(image,"png",it);it.toByteArray()};val f=PendingSellerDoc.from(current,current.reviews.single(),bytes)!!;check(f.valid()&&f.same(bytes))
 check(store.original(f.key).code()==404&&store.read("bank_statement",20).body()!!.data.totalMatching==current.totalMatching)
 check(mer.submit(f,bytes).code()==409)
 val reply=store.submit(f,bytes);check(reply.code()==201);val original=reply.body()!!.data;check(original.matches(f)&&!original.issuerVerified&&!original.publiclyPublished)
 check(store.submit(f,bytes).code()==409);val recovered=client("neighbor").original(f.key).body()!!.data;check(recovered==original&&recovered.matches(f))
 check(mer.original(f.key).code()==404&&mer.privateImage(original.documentId).code()==404)
 val exact=store.read(id=original.documentId).body()!!.data;check(exact.valid("neighbor",null,original.documentId)&&exact.rows.single().status=="pending"&&exact.rows.single().privateFileRoute!=null)
 val img=store.privateImage(original.documentId);check(img.isSuccessful&&img.headers()["Cache-Control"]?.contains("no-store")==true&&img.body()!!.use{it.bytes()}.contentEquals(bytes))
 check(store.read("bank_statement",20).body()!!.data.totalMatching==current.totalMatching+1)
 println("PASS native original private filing; 31 owner-only history rows; exact masked source, selected synthetic PNG, one original, separate reviewer outcome, cross-supplier isolation, inside-app read with no-store and zero public publication.")
}
