import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.seller.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
import java.awt.image.BufferedImage
import javax.imageio.ImageIO
import java.io.ByteArrayOutputStream

fun main(args:Array<String>)=runBlocking {
 val file=args.single();require(Regex("/tmp/zylod-seller-application-[A-Za-z0-9_-]+/actors[.]json").matches(file)&&File(file).canonicalPath==file)
 val actors=Json.parseToJsonElement(File(file).readText()).jsonObject
 fun client(k:String)=reviewedOwnerWire("http://127.0.0.1:3430",actors.getValue(k).jsonPrimitive.content){true}.create(SellerApplicantApi::class.java)
 val owner=client("neighbour");val other=client("unconfirmed");val approved=client("applicant")
 val old=approved.book(2).body()!!.data;check(old.valid("applicant")&&old.application?.roleGranted==true&&old.accountRole=="supplier"&&!old.canReview()&&old.next!=null)
 val next=approved.book(2,old.next).body()!!.data;check(next.valid("applicant")&&old.documents.none{d->next.documents.any{it.id==d.id}})
 val v=owner.book(20).body()!!.data;check(v.valid("neighbour")&&v.canReview()&&v.application==null&&v.policies.all{it.available});val unconfirmed=other.book(20).body()!!.data;check(unconfirmed.valid("unconfirmed")&&!unconfirmed.canReview()&&unconfirmed.verifiedPhone==null)
 val bmp=BufferedImage(16,12,BufferedImage.TYPE_INT_RGB).apply{for(x in 0 until width)for(y in 0 until height)setRGB(x,y,0x337466)}
 val bytes=ByteArrayOutputStream().use{ImageIO.write(bmp,"png",it);it.toByteArray()}
 val fields=ApplicantFields("Synthetic Bengal Mills","Applicant Example","wholesaler","Dhaka","Fixture zone","not-theirs")
 check(appIntent(v,fields,"bn-BD","bank_statement",bytes)==null)
 val intent=appIntent(v,fields,"bn-BD","trade_license",bytes)!!;val review=owner.preview(intent).body()!!.data;check(review.valid(v,intent)&&review.bankReference?.let{!it.verified&&it.last4=="4321"}==true)
 check(owner.book(1).body()!!.data.application==null);val f=AppFrozen.create(v,review,intent)!!;check(owner.original(f.key).code()==404&&other.original(f.key).code()==404)
 val rr=owner.submit(f,v,review,intent,bytes);check(rr.code()==201);val orig=rr.body()!!.data;check(orig.matches(f)&&!orig.roleGranted&&!orig.publiclyListed)
 check(owner.submit(f,v,review,intent,bytes).code()==409);val cold=client("neighbour").original(f.key).body()!!.data;check(cold==orig&&cold.matches(f))
 val exact=owner.book(id=orig.documentId).body()!!.data;check(exact.valid("neighbour",orig.documentId)&&exact.accountRole=="buyer"&&!exact.application!!.roleGranted&&exact.documents.single().decision=="pending")
 check(other.book(id=orig.documentId).code()==404&&other.original(f.key).code()==404&&approved.privateImage(orig.documentId).code()==404)
 val doc=owner.privateImage(orig.documentId);check(doc.isSuccessful&&doc.body()!!.use{it.bytes()}.contentEquals(bytes))
 val second=appIntent(exact,fields.copy(company="Synthetic Revised Mills"),"bn-BD","nid_front",bytes)!!;val rp=owner.preview(second).body()!!.data;check(rp.valid(exact,second)&&rp.priorAcceptedDocumentsWillReopen&&rp.action=="amend_application")
 val fk=AppFrozen.create(exact,rp,second)!!;val revised=owner.submit(fk,exact,rp,second,bytes).body()!!.data;check(revised.matches(fk)&&revised.reopenedPriorAcceptedEvidence&&!revised.roleGranted)
 check(owner.original(f.key).body()!!.data==orig&&owner.book(20).body()!!.data.let{it.valid("neighbour")&&it.documents.size==2&&it.accountRole=="buyer"})
 println("PASS actual private native application with all three exact published policy revisions; masked owner bank reference, verified contact guard, no role on original or amendment, unchanged original after business identity correction, isolated owner document reads; no external identity, banking or production action.")
}
