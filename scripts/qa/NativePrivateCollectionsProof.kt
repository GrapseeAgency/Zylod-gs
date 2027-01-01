import com.zylod.wholesale.ui.wishlist.*
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.io.File

/** Synthetic localhost source; replay the exact original after edit, remove and deletion. */
fun main(args:Array<String>)=runBlocking{
 val path=args.single();require(Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+/actors[.]json").matches(path)&&File(path).canonicalPath==path)
 val actors=Json.parseToJsonElement(File(path).readText()).jsonObject
 fun api(k:String)=reviewedOwnerWire("http://127.0.0.1:3402",actors.getValue(k).jsonPrimitive.content){true}.create(PrivateCollectionApi::class.java)
 val a=api("owner");val other=api("other");var after:String?=null;val seen=mutableSetOf<String>();var expected:Int?=null;do{val p=a.folders(17,after).body()!!.data;check(p.valid("owner")&&p.rows.all{seen.add(it.id)});after=p.next;expected=p.totalMatching}while(after!=null);check(seen.size==expected&&seen.size>=50)
 suspend fun send(e:FolderEdit):Pair<FrozenFolder,FolderOriginal>{val f=e.freeze()!!;val r=a.file(f.key,e.body()!!);check(r.code()==201){"filing status "+r.code()};val o=r.body()!!.data;check(f.matches(o));return f to o}
 val (created,first)=send(FolderEdit("owner","create",name=" সুতি কাপড় ",description=" গুদামের জন্য "))
 val id=first.collectionId;check(first.privacyAtFiling=="PRIVATE"&&first.recordCountAfter==0&&other.members(id,20).code()==404&&other.original(created.key).code()==404)
 suspend fun detail()=a.members(id,20).body()!!.data.also{check(it.valid("owner",id))}
 val fresh=detail().collection;val invalid=FolderEdit("owner","add",fresh,chosen=listOf("blue","draft"));val bad=invalid.freeze()!!;check(a.file(bad.key,invalid.body()!!).code()==409&&detail().rows.isEmpty())
 val (_,added)=send(FolderEdit("owner","add",fresh,chosen=listOf("plain","blue","foreign")));check(added.affectedMembers==3)
 val live=detail();val blue=live.rows.single{it.product.productId=="blue"};check(blue.product.minimumQuote?.low==74.55&&blue.product.bundleSize==12.0&&live.rows.single{it.product.productId=="foreign"}.product.minimumQuote==null)
 check(a.members(id,null,one=blue.id).body()!!.data.valid("owner",id,blue.id));check(other.members(id,null,one=blue.id).code()==404)
 val stale=FolderEdit("owner","edit",fresh,name="Stale");check(a.file(stale.freeze()!!.key,stale.body()!!).code()==409)
 val (renamed,edit)=send(FolderEdit("owner","edit",live.collection,name=" পুনর্গঠিত ",description=""));check(edit.recordCountAfter==3&&detail().collection.description==null)
 val (rm,rem)=send(FolderEdit("owner","remove",detail().collection,memberId=blue.id));check(rem.affectedMembers==1&&detail().totalMatching==2&&a.members(id,null,one=blue.id).code()==404)
 val (del,last)=send(FolderEdit("owner","delete",detail().collection));check(last.affectedMembers==2&&last.recordCountAfter==0&&a.members(id,20).code()==404)
 listOf(created to first,renamed to edit,rm to rem,del to last).forEach{(ctx,old)->val read=a.original(ctx.key).body()!!.data;check(ctx.matches(read)&&old==read)}
 val db=File(File(path).parent,"fixture.sqlite");val proc=ProcessBuilder("python3","-c","import sys,sqlite3;c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True);print(c.execute('select count(*) from orders').fetchone()[0],c.execute('select count(*) from payments').fetchone()[0])",db.canonicalPath).start();check(proc.inputStream.bufferedReader().readText().trim()=="1 0"&&proc.waitFor()==0)
 println("PASS native collections 126/127: whole private register, Bangla name/description, empty private create, indivisible add, exact 12-piece vs foreign quote, changed revision refused, precise member remove, deletion and four unchanged originals; no new order or sharing.")
}
