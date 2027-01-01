import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.seller.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
fun main(args:Array<String>)=runBlocking{
 val file=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(file)&&File(file).canonicalPath==file)
 val a=Json.parseToJsonElement(File(file).readText()).jsonObject;val url="http://127.0.0.1:3439"
 fun client(who:String)=reviewedOwnerWire(url,a.getValue(who).jsonPrimitive.content){true}.create(PublicStoreApi::class.java)
 val guest=Retrofit.Builder().baseUrl(url+"/").addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(PublicStoreApi::class.java)
 val buyer=client("owner");val shop=client("merchant");check(guest.ownerPointer().code()==401&&buyer.ownerPointer().code()==403)
 val pointer=shop.ownerPointer().body()!!.data;check(pointer.valid()&&pointer.id!="merchant");val p=guest.selected(pointer.id).body()!!.data
 check(p.valid(pointer.id)&&p.bio()=="A named shop public story"&&p.featuredProducts.map{it.id}==listOf("blue")&&!p.publicContact.canCurrentViewerInquire&&!p.publicContact.accountContactPublished)
 check(buyer.selected(pointer.id).body()!!.data.publicContact.canCurrentViewerInquire);val second=guest.selected("merchant").body()!!.data;check(second.valid("merchant")&&second.companyName!=p.companyName&&second.products.isEmpty())
 check(guest.selected("closed").code()==404&&guest.selected("phantom").code()==404);val all=p.products.map{it.tile(p.companyName)};check(all.all{it.valid()}&&all.none{it.productId in setOf("draft","retired")});val blue=p.featuredProducts.single{it.id=="blue"}.tile(p.companyName);check(blue.bundleSize==12.0&&blue.moq==1.5&&blue.minimumQuote?.low==74.55);check(p.products.size==24&&p.counts.products>24)
 // Move the fixture's older foreign listing into the first preview window, without touching its price, approval or stock.
 val sql="""import sys,sqlite3,pathlib
d=pathlib.Path(sys.argv[1]).resolve(strict=True);assert d.parent.name.startswith('zylod-saved-register-') and d.name=='fixture.sqlite'
with sqlite3.connect(d) as c:
 assert c.execute("update products set createdAt=(select max(createdAt)+1000 from products) where id='foreign' and currency='USD' and supplierId=?",(sys.argv[2],)).rowcount==1"""
 check(ProcessBuilder("python3","-c",sql,File(File(file).parentFile,"fixture.sqlite").path,p.id).inheritIO().start().waitFor()==0)
 val refreshed=guest.selected(p.id).body()!!.data;check(refreshed.valid(p.id));val foreign=refreshed.products.single{it.id=="foreign"}.tile(p.companyName);check(foreign.listedCurrency=="USD"&&foreign.minimumQuote==null)
 println("PASS actual native Retrofit: guest and buyer opened exact first public profile, account/profile collision opened only the other named shop; public bio and approved goods only, confirmed BDT 74.55 per 12-piece option at MOQ 1.5, no USD quote; owner pointer distinct, hidden/wrong role denied, no write attempted.")
}
