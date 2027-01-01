import com.zylod.wholesale.ui.wishlist.*
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.File
import java.util.UUID

/** Run only against the synthetic, disposable CLI fixture. The bearer invitation never reaches stdout. */
fun main(args:Array<String>)=runBlocking {
 val f=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(f)&&File(f).canonicalPath==f)
 val accounts=Json.parseToJsonElement(File(f).readText()).jsonObject
 val host="http://127.0.0.1:3404"
 fun asOwner(who:String)=reviewedOwnerWire(host,accounts.getValue(who).jsonPrimitive.content){true}.create(GrantApi::class.java)
 val native=asOwner("owner");val other=asOwner("other")
 val net=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).addInterceptor{chain->
   val q=chain.request();check(q.header("Authorization")==null&&q.header("Cookie")==null&&q.url.encodedPath=="/api/partner-sheets/read"&&q.url.query==null);chain.proceed(q)
 }.build()
 val public=Retrofit.Builder().baseUrl(host+"/").client(net).addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(PublicPartnerApi::class.java)
 val before=native.list(50).body()!!.data.also{check(it.valid("owner"))}.rows.size
 val d=SheetDecision("owner","issue","wishlist",members=listOf("wish-blue","readded-to-private"),days=7,prices=false)
 check(native.preview(d.copy(members=listOf("other-blue")).intent()!!).code()==409);check(native.preview(d.copy(members=listOf("wish-draft")).intent()!!).code()==409)
 val p=native.preview(d.intent()!!).body()!!.data;check(p.valid(d)&&p.rows.size==2&&p.rows.all{it.minimumQuote==null});check(native.list(50).body()!!.data.rows.size==before)
 val k=FrozenSheetGrant.from(d,p)!!;check(native.original(k.key).code()==404)
 val filing=native.file(k.key,GrantRequest(d.intent()!!,p.reviewKey));check(filing.code()==201);val orig=filing.body()!!.data;check(k.matches(orig)&&!orig.showPricesAtIssue)
 val publicToken=orig.linkToken!!;check(PartnerInvitation.parse(partnerUrl("https://zylod.com",publicToken,false)!!)!!.secret==publicToken)
 val restored=asOwner("owner").original(k.key).body()!!.data;check(k.matches(restored)&&restored.sheetId==orig.sheetId);check(other.original(k.key).code()==404)
 val selection=native.list(null,id=orig.sheetId).body()!!.data;check(selection.valid("owner",orig.sheetId)&&selection.rows.single().memberCountAtIssue==2)
 val open=native.selected(orig.sheetId).body()!!.data;check(open.valid("owner",orig.sheetId)&&open.linkToken==publicToken);check(other.selected(orig.sheetId).code()==404)
 val view=public.read(PublicSheetToken(publicToken)).body()!!.data;check(view.valid()&&!view.showPrices&&view.items.map{it.productId}.toSet()==setOf("plain","blue")&&view.items.all{it.minimumQuote==null&&it.quoteState==null})
 val priced=d.copy(members=listOf("wish-blue"),days=1,prices=true)
 val priceReview=native.preview(priced.intent()!!).body()!!.data;check(priceReview.valid(priced));val k2=FrozenSheetGrant.from(priced,priceReview)!!
 val pricedOriginal=native.file(k2.key,GrantRequest(priced.intent()!!,priceReview.reviewKey)).body()!!.data;check(k2.matches(pricedOriginal))
 val price=public.read(PublicSheetToken(pricedOriginal.linkToken!!)).body()!!.data;check(price.valid()&&price.items.single().minimumQuote?.let{it.low==77.25&&it.quantity==1.5&&it.currency=="BDT"}==true)
 val cancel=SheetDecision("owner","revoke",sheetId=orig.sheetId);val review=native.preview(cancel.intent()!!).body()!!.data;check(review.valid(cancel)&&public.read(PublicSheetToken(publicToken)).code()==200)
 val key=FrozenSheetGrant.from(cancel,review)!!;val closed=native.file(key.key,GrantRequest(cancel.intent()!!,review.reviewKey)).body()!!.data
 check(key.matches(closed)&&closed.currentStatus=="revoked"&&closed.linkToken==null&&public.read(PublicSheetToken(publicToken)).code()==404)
 val inactive=asOwner("owner").original(k.key).body()!!.data;check(k.matches(inactive)&&inactive.linkToken==null)
 val choice=native.selected(orig.sheetId).body()!!.data;check(choice.valid("owner",orig.sheetId)&&choice.linkToken==null)
 check(public.read(PublicSheetToken(pricedOriginal.linkToken!!)).code()==200&&native.list(50).body()!!.data.rows.size==before+2)
 println("PASS exact two selected members, hidden prices without owner credentials, one explicitly priced fractional pack, lost filing acknowledgement by original key, other owner denied, revoking one link does not revoke the other. No share target or checkout invoked.")
}
