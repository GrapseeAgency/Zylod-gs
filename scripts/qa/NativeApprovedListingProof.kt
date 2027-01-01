import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.seller.*
import com.zylod.wholesale.ui.suppliercore.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(f.canonicalPath==f.path&&Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f.path));val who=Json.parseToJsonElement(f.readText()).jsonObject
 val source=Json.parseToJsonElement(File(f.parentFile,"listing-terms.json").readText()).jsonObject
 val draft=ListingDraft(form=SupplierFormsFormFields(name="বাংলা পাইকারি তোয়ালে",categoryId=source.getValue("categoryId").jsonPrimitive.content,categoryLabel="Synthetic towels",sku="NATIVE-NEW",description="Synthetic cotton packs",unit="pcs",bundleSize="১২",moq="১.২৫",basePrice="১২৩.৭৫",stockQuantity=""),
    variants=listOf(SupplierFormsVariantRow("রং","লাল","NATIVE-RED","১.২৫"),SupplierFormsVariantRow("রং","নীল","NATIVE-BLUE","২.৫","১২৫.৫")),
    tiers=listOf(SupplierFormsTierRow("২","","১১৫.২৫")),specifications=listOf(AuthorSpec("উপাদান","তুলা"),AuthorSpec("বুনন","টেরি")))
 fun api(o:String)=reviewedOwnerWire("http://127.0.0.1:3465",who.getValue(o).jsonPrimitive.content){true}.create(ListingAuthorApi::class.java)
 val a=api("merchant");val b=api("other-author");val gate=a.gate().body()!!.data;check(gate.valid()&&b.gate().body()!!.data.supplier.id!=gate.supplier.id);check(api("owner").gate().code()==403)
 val terms=checkNotNull(draft.body(gate.ownerId,gate.supplier.id)){draft.issues().keys};check(terms.getValue("stockQuantity").jsonPrimitive.double==3.75);val p=a.preview(terms).body()!!.data;check(p.valid(gate,terms)){"reviewed category path or canonical payload mismatch"};val key=ListingKey.from(p);check(a.original(key.key).code()==404)
 check(b.file(key.key,p.reviewRevision,terms).code()==409)
 val r=a.file(key.key,p.reviewRevision,terms);check(r.code()==201){"original HTTP "+r.code()};val original=a.original(key.key).body()!!;check(key.matches(original)){"returned product terms not original staged terms"}
 check(a.original(key.key).body()!!.data==original.data&&b.original(key.key).code()==404);check(original.data.getValue("variants").jsonArray.size==2&&original.data.getValue("specifications").jsonArray.size==2&&original.data.getValue("isApproved").jsonPrimitive.boolean==false)
 println("PASS native real approved-supplier review, exact two-variant identity and declared commercial quantity/pack terms; cancelled previews no product, original verified with no resubmit, cross-store revision refused; listing has no marketplace approval.")
}
