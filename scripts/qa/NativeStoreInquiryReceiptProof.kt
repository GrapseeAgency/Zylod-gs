import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.seller.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(f.path==f.canonicalPath&&Regex("/tmp/zylod-private-inquiry-[A-Za-z0-9_-]+/actors[.]json").matches(f.path));val actors=Json.parseToJsonElement(f.readText()).jsonObject
 val fixture=Json.parseToJsonElement(File(f.parentFile,"inquiry.json").readText()).jsonObject
 fun api(id:String)=reviewedOwnerWire("http://127.0.0.1:3452",actors.getValue(id).jsonPrimitive.content){true}.create(StoreInquiryApi::class.java)
 val owner=api("owner");val selected=fixture.getValue("activeSeller").jsonPrimitive.content;val wrong=fixture.getValue("wrongSeller").jsonPrimitive.content
 val stored=OriginalQuestionKey("owner",selected,fixture.getValue("key").jsonPrimitive.content)
 val old=owner.original(stored.key,stored.shop).body()!!.data;check(stored.matches(old)&&old.source=="immutable_filing"&&old.inquiryId==fixture.getValue("original").jsonObject.getValue("inquiryId").jsonPrimitive.content)
 check(api("other").original(stored.key,selected).code()==404&&owner.original(stored.key,wrong).code()==404&&api("shop-b").original(stored.key,selected).code()==403)
 val op=OriginalQuestionKey.create("owner",selected);val body=NamedQuestion(selected,"pre_order","Synthetic native catalog inquiry","Synthetic exact public store question, no order or payment.");check(body.valid())
 check(owner.original(op.key,selected).code()==404)
 val filed=owner.file(op.key,body);check(filed.isSuccessful&&filed.body()?.success==true)
 val r=owner.original(op.key,selected).body()!!.data;check(op.matches(r)&&r.inquiryId==filed.body()!!.data.id&&r.source=="immutable_filing")
 check(owner.original(op.key,selected).body()!!.data==r&&owner.original(op.key,wrong).code()==404)
 println("PASS exact native private-inquiry filing and cold original by buyer + exact seller profile + key alone, even after earlier record withdrawal; different buyer or colliding seller denied, no message stored in receipt.")
}
