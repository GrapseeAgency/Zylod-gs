import com.zylod.wholesale.ui.search.*
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File

/** Independent native transport, disposable source checkout only. No real search, order or customer. */
fun main(args:Array<String>)=runBlocking {
 val path=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(path)&&File(path).canonicalPath==path)
 val actors=Json.parseToJsonElement(File(path).readText()).jsonObject
 val db=File(File(path).parent,"fixture.sqlite");require(db.isFile)
 fun api(k:String)=reviewedOwnerWire("http://127.0.0.1:3400",actors.getValue(k).jsonPrimitive.content){true}.create(PrivateHistoryApi::class.java)
 fun fixture(q:String):String{val cmd=ProcessBuilder("python3","-c","import sqlite3,sys\nc=sqlite3.connect(sys.argv[1],timeout=10)\n"+q,db.canonicalPath).redirectErrorStream(true).start();val out=cmd.inputStream.bufferedReader().readText();check(cmd.waitFor()==0){out.takeLast(300)};return out.trim()}
 val a=api("owner");val b=api("other")
 val finance="print([c.execute('select count(*) from '+t).fetchone()[0] for t in ['orders','payments','walletTransactions','cartItems','popularSearches']])"
 val before=fixture(finance)
 val seen=mutableSetOf<String>();var cursor:String?=null;var pages=0
 do {val w=a.searches(20,cursor).body()!!;check(w.success&&w.meta.valid("owner","search",w.data.size)&&w.meta.totalMatching==50)
     check(w.data.all{it.valid("owner",null,null)&&seen.add(it.id)});cursor=w.meta.next;pages++}while(cursor!=null)
 check(seen.size==50&&pages==3)
 val voice=a.searches(20,type="voice").body()!!.data.single();check(voice.valid("owner","voice",null))
 val same=a.searches(20,type="text").body()!!.data.single{it.query==voice.query};check(same.id!=voice.id&&b.searches(null,id=same.id).code()==404)
 fixture("c.execute(\"update searchHistory set filters=? where id=? and userId='owner'\",('{\\\"category\\\":\\\"woven\\\",\\\"minPrice\\\":\\\"35.50\\\"}', '"+same.id+"'));c.commit()")
 val record=a.searches(null,id=same.id,type="text").body()!!.data.single();check(record.valid("owner","text",same.id))
 check(replayParameters(record.filters,"new & exact")=="search=new%20%26%20exact&category=woven&minPrice=35.50")
 check(replayParameters("""{"warehouse":"private"}""","x")==null)
 fixture("c.executemany(\"insert into browsingHistory(id,buyerId,productId,viewedAt) values(?, 'owner', ?, 1720000000000)\", [('native-'+k,k) for k in ['blue','foreign','draft']]);c.commit()")
 val views=a.views(20).body()!!;check(views.meta.valid("owner","viewed",views.data.size)&&views.data.all{it.valid(null)}&&views.data.none{it.id=="native-draft"})
 val blue=a.views(null,id="native-blue").body()!!.data.single().product
 val foreign=a.views(null,id="native-foreign").body()!!.data.single().product
 check(blue.requiresVariant&&blue.moq==1.5&&blue.bundleSize==12.0&&blue.purchaseTerms?.min==74.55)
 check(foreign.currency=="USD"&&foreign.purchaseTerms?.available==false&&foreign.purchaseTerms.min==null)
 check(a.views(null,id="native-draft").code()==404&&b.views(null,id="native-blue").code()==404)
 val public=a.discover().body()!!;check(public.valid()&&public.discovery.items.map{it.id}==listOf("woven"))
 val old=FrozenClear.from(a.preview("viewed","all",null).body()!!.data)!!
 check(old.count>views.data.size)
 fixture("c.execute(\"insert into browsingHistory(id,buyerId,productId,viewedAt) values('after-review','owner','plain',1720000000001)\");c.commit()")
 check(a.clear(old.key,old.input).code()==409&&a.original("viewed","all",null,old.key).code()==404)
 val one=FrozenClear.from(a.preview("search","one",same.id).body()!!.data)!!
 check(a.original("search","one",same.id,one.key).code()==404)
 val wr=a.clear(one.key,one.input);check(wr.code()==201&&one.matches(wr.body()!!.data))
 check(a.searches(null,id=voice.id).body()!!.data.single().searchType=="voice"&&a.searches(null,id=same.id).code()==404)
 fixture("c.execute(\"insert into searchHistory(id,userId,query,searchType,createdAt) select 'returned-text','owner',query,'text',CURRENT_TIMESTAMP from searchHistory where id=?\",('"+voice.id+"',));c.commit()")
 val original=a.original("search","one",same.id,one.key).body()!!.data;check(one.matches(original)&&b.original("search","one",same.id,one.key).code()==404)
 check(a.searches(null,id="returned-text").body()!!.data.single().query==voice.query)
 check(fixture(finance)==before)
 println("PASS native 124/125: 50 private searches across three windows, distinct typed/voice same phrase, exact filter replay; current BDT 12-piece vs foreign quote, withdrawn hidden; stale all refused; one selected removal with original after re-add, other owner unaffected, no commerce/public ranking changes.")
}
