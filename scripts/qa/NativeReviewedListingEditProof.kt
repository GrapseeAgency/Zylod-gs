import com.zylod.wholesale.data.api.isolatedEditWire
import com.zylod.wholesale.ui.seller.*
import com.zylod.wholesale.ui.suppliercore.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File

fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(f.canonicalPath==f.path&&Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f.path))
 val actors=Json.parseToJsonElement(f.readText()).jsonObject;val seeded=Json.parseToJsonElement(File(f.parentFile,"structured-specs.json").readText()).jsonObject
 val id=seeded.getValue("id").jsonPrimitive.content
 fun api(actor:String)=isolatedEditWire("http://127.0.0.1:3463",actors.getValue(actor).jsonPrimitive.content){true}.create(ListingEditApi::class.java)
 val a=api("merchant");val neighbor=api("other-author");val current=a.current(id).body()!!.data
 check(current.ok("merchant",id)&&neighbor.current(id).code()==404&&api("owner").current(id).code()==403)
 val draft=EditTerms.from(current)!!;check(draft.options.isEmpty()&&draft.bands.isEmpty()&&draft.specs.isEmpty())
 val edit=draft.copy(form=draft.form.copy(name="Native revised cotton",basePrice="১৩০.৫০"),options=listOf(EditOption(value=SupplierFormsVariantRow("রং","লাল","NATIVE-EDIT-RED","১.২৫")),EditOption(value=SupplierFormsVariantRow("রং","নীল","NATIVE-EDIT-BLUE","৫"))),bands=listOf(EditBand(value=SupplierFormsTierRow("২","","১০১.২৫"))),specs=listOf(EditSpec(value=AuthorSpec("উপাদান","তুলা")),EditSpec(value=AuthorSpec("সুতা","নীল"))))
 val b=checkNotNull(edit.body(current));val p=checkNotNull(a.preview(id,b).body()).data;check(p.ok(current,b)){"edit preview differs from the exact staged terms or identity"}
 val key=EditKey.from(p);check(a.original(id,key.key).code()==404);val sent=a.file(id,key.key,p.reviewRevision,b);check(sent.isSuccessful){"edit filing HTTP "+sent.code()}
 val original=a.original(id,key.key).body()!!.data;check(key.matches(original)&&neighbor.original(id,key.key).code()==404)
 val fresh=a.current(id).body()!!.data;val d2=EditTerms.from(fresh)!!;check(d2.options.size==2&&d2.bands.size==1&&d2.bands[0].id!=null&&d2.options.all{it.id!=null})
 val cut=d2.copy(specs=listOf(d2.specs[1].copy(value=AuthorSpec("সুতা","সবুজ"))));val b2=cut.body(fresh)!!;val p2=a.preview(id,b2).body()!!.data
 check(p2.ok(fresh,b2)&&p2.specificationChanges.removedIds==listOf(d2.specs[0].id)&&a.file(id,java.util.UUID.randomUUID().toString(),p.reviewRevision,b).code()==409)
 val key2=EditKey.from(p2);check(a.file(id,key2.key,p2.reviewRevision,b2).isSuccessful);check(key2.matches(a.original(id,key2.key).body()!!.data))
 check(a.original(id,key.key).body()!!.data==original)
 println("PASS exact owner listing, 2 stable options, original tier ID, ordered specification edit/removal, refused stale revision, two strictly confirmed changes and the first original still independently readable. No order or payment API called.")
}
