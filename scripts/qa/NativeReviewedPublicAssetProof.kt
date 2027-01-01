import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.seller.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
import java.util.UUID
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.MediaType.Companion.toMediaType
fun main(args:Array<String>)=runBlocking{
 val f=File(args.single());require(f.canonicalPath==f.path&&Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f.path));val who=Json.parseToJsonElement(f.readText()).jsonObject
 fun api(o:String)=reviewedOwnerWire("http://127.0.0.1:3461",who.getValue(o).jsonPrimitive.content){true}.create(ListingAuthorApi::class.java)
 val a=api("merchant");val other=api("other-uploader")
 val fxs=Json.parseToJsonElement(File(f.parentFile,"public-assets.json").readText()).jsonObject
 val expected=fxs["original"]?.jsonObject
 val shop=expected?.get("supplierProfileId")?.jsonPrimitive?.content?:fxs["supplierProfileId"]?.jsonPrimitive?.content
 for((name,mime) in listOf("photo.jpg" to "image/jpeg","silent.mp4" to "video/mp4")){
    val media=File(f.parentFile,name);val key=UUID.randomUUID().toString();val body=MultipartBody.Part.createFormData("file","native-public-"+name,media.asRequestBody(mime.toMediaType()))
    check(a.asset(key).code()==404);check(a.upload(key,"false",body).code()==428);val sent=a.upload(key,"true",body)
    check(sent.code()==201){"new public asset HTTP "+sent.code()};val result=sent.body()!!.data;val scope=shop?:result.supplierProfileId
    val op=AssetKey("merchant",scope,key,mime,media.length());check(op.matches(result))
    check(other.asset(key).code()==404&&a.asset(key).body()!!.data==result&&!result.listingAttached)
 }
 println("PASS native public image and silent video only with explicit public consent, separately scoped original after same input, no listing association or publication implied.")
}
