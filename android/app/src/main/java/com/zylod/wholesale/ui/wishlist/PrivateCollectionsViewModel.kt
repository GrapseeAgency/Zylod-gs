package com.zylod.wholesale.ui.wishlist

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class FolderUi(val page:String="collections",val owner:String?=null,val busy:Boolean=true,val issue:String?=null,
 val folders:List<PrivateFolder> = emptyList(),val next:String?=null,val total:Int?=null,val current:PrivateFolder?=null,val members:List<PrivateMember> = emptyList(),val selected:PrivateMember?=null,
 val filingTrace:String?=null,val stage:String="list",val name:String="",val description:String="",val products:List<ShelfRow> = emptyList(),val productNext:String?=null,val productTotal:Int?=null,val chosen:Set<String> = emptySet(),
 val review:FolderEdit?=null,val frozen:FrozenFolder?=null,val receipt:FolderOriginal?=null,val absent:Boolean=false,val last:Boolean=false)
internal class PrivateCollectionsViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(FolderUi());val state=m.asStateFlow();private var generation=0;private var task:Job?=null;private var host="";private var token:String?=null
 private var a:PrivateCollectionApi?=null;private var shelf:SavedShelfApi?=null;private var prefix="";private var initial:String?=null;private var initialMember:String?=null
 fun live()=token!=null&&token==SessionManager.token()&&host.isNotEmpty()&&host==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(g:Int)=generation==g&&live()
 fun leave(){generation++;task?.cancel();token=null;host="";prefix="";a=null;shelf=null;m.value=FolderUi()}
 private fun problem(code:Int)=when(code){401->"login";403->"denied";404->"missing";409->"changed";429->"throttle";else->"read"}
 private fun saved(k:String)=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenFolder.serializer(),it).also{p->require(p.valid()&&p.owner==m.value.owner)}}
 private fun err(r:retrofit2.Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 fun enter(page:String,id:String?,member:String?=null){
   leave();val g=generation;initial=id;initialMember=member;m.value=FolderUi(page=page)
   if(page !in setOf("collections","create-collection","collection-detail","edit-collection")||page in setOf("collection-detail","edit-collection")&&id==null||id!=null&&(id.isBlank()||id.length>190)||member!=null&&(id==null||member.isBlank()||member.length>190)||page=="create-collection"&&id!=null){m.value=m.value.copy(issue="scope",busy=false);return}
   val t=SessionManager.token()?:kotlin.run{m.value=m.value.copy(issue="login",busy=false);return};token=t
   task=viewModelScope.launch{try{val base=ServerConfig.resolve(ctx).trimEnd('/');if(g!=generation||t!=SessionManager.token())return@launch;host=base
       val w=isolatedEditWire(base,t){active(g)};val p=w.create(CurrentProfileApi::class.java).profile();if(!active(g))return@launch
       val owner=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:kotlin.run{m.value=m.value.copy(issue=problem(p.code()),busy=false);return@launch}
       a=w.create(PrivateCollectionApi::class.java);shelf=w.create(SavedShelfApi::class.java);prefix="zylod_folder_original_"+contactDigest(base,owner);m.value=m.value.copy(owner=owner)
       val f=saved(prefix);m.value=m.value.copy(last=saved(prefix+"_last")!=null)
       when{f!=null->original(f,g);page=="create-collection"->m.value=m.value.copy(stage="create",busy=false);id==null->folders(false,g);else->contents(id,member,false,g,page=="edit-collection")}
   }catch(e:CancellationException){throw e}catch(_:Exception){if(g==generation)m.value=m.value.copy(issue="read",busy=false)}}
 }
 private suspend fun folders(more:Boolean,g:Int){
   val s=m.value;val api=a?:return;val owner=s.owner?:return;val after=s.next.takeIf{more};m.value=s.copy(stage="list",selected=null,current=null,members=emptyList(),issue=null,busy=true,review=null,chosen=emptySet())
   val r=api.folders(20,after);if(!active(g))return;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner)&&!(after!=null&&it.data.next==after)}?.data
   m.value=if(p==null)m.value.copy(issue=problem(r.code()),busy=false)else m.value.copy(folders=((if(more)s.folders else emptyList())+p.rows).distinctBy{it.id},next=p.next,total=p.totalMatching,busy=false)
 }
 private suspend fun contents(id:String,one:String?,more:Boolean,g:Int,edit:Boolean=false){
   val s=m.value;val api=a?:return;val owner=s.owner?:return;val after=s.next.takeIf{more};m.value=s.copy(issue=null,busy=true,review=null)
   val r=api.members(id,if(one==null)20 else null,after,one);if(!active(g))return
   val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,id,one)&&!(after!=null&&it.data.next==after)}?.data
   if(p==null){m.value=m.value.copy(busy=false,issue=problem(r.code()),selected=null);return}
   if(more&&s.current?.revision!=p.collection.revision){m.value=m.value.copy(busy=false,issue="changed",next=null);return}
   m.value=if(one!=null)m.value.copy(stage="member",busy=false,current=p.collection,selected=p.rows.single(),review=null)
      else m.value.copy(stage=if(edit)"edit"else"contents",busy=false,current=p.collection,selected=null,members=((if(more)s.members else emptyList())+p.rows).distinctBy{it.id},
          next=p.next,total=p.totalMatching,name=p.collection.name,description=p.collection.description.orEmpty(),chosen=emptySet(),review=null)
 }
 private fun run(block:suspend (Int)->Unit){if(!live()||m.value.busy||m.value.frozen!=null)return;val g=generation
    task=viewModelScope.launch{try{block(g)}catch(e:CancellationException){throw e}catch(_:Exception){if(active(g))m.value=m.value.copy(issue="read",busy=false)}}}
 fun list(more:Boolean=false){run{g->if(!more||m.value.next!=null)folders(more,g)}}
 fun open(id:String,one:String?=null,more:Boolean=false,edit:Boolean=false){run{g->if(!more||m.value.next!=null)contents(id,one,more,g,edit)}}
 fun create(){if(live()&&!m.value.busy&&m.value.frozen==null)m.value=m.value.copy(stage="create",current=null,name="",description="",selected=null,review=null,issue=null)}
 fun field(n:String,d:String){if(!m.value.busy&&live()&&m.value.stage in setOf("create","edit"))m.value=m.value.copy(name=n,description=d,review=null)}
 fun prepare(action:String){
    val s=m.value;val o=s.owner?:return;if(!live()||s.busy||s.frozen!=null)return
    if(action=="create"&&s.stage!="create"||action=="edit"&&s.stage!="edit"||action=="remove"&&s.stage!="member"||action=="add"&&s.stage!="pick"||action=="delete"&&s.stage!="contents")return
    val e=FolderEdit(o,action,if(action=="create")null else s.current,s.name,s.description,s.chosen.toList(),s.selected?.id)
    if(e.body()==null){m.value=s.copy(issue="fields");return};m.value=s.copy(stage="review",review=e,issue=null)
 }
 fun pick(more:Boolean=false){val s=m.value;if(s.current==null||more&&s.productNext==null)return
    run{g->val db=shelf?:return@run;val after=s.productNext.takeIf{more};m.value=s.copy(busy=true,stage="pick",issue=null,review=null)
        val r=db.list("wishlist",20,after);if(!active(g))return@run
        val page=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(s.owner!!,"wishlist")&&!(after!=null&&it.data.next==after)}?.data
        m.value=if(page==null)m.value.copy(busy=false,issue=problem(r.code()))else m.value.copy(busy=false,products=((if(more)s.products else emptyList())+page.rows).distinctBy{it.id},productNext=page.next,productTotal=page.totalMatching)
    }}
 fun toggle(row:ShelfRow){val s=m.value;val p=row.product?:return;if(!live()||s.busy||s.stage!="pick"||p.publication!="published"||s.products.none{it==row})return
    val chosen=if(p.productId in s.chosen)s.chosen-p.productId else if(s.chosen.size<100)s.chosen+p.productId else return;m.value=s.copy(chosen=chosen,issue=null)}
 private suspend fun original(f:FrozenFolder,g:Int){
    val api=a?:return;val s=m.value;m.value=s.copy(stage="receipt",frozen=f,busy=true,issue=null,review=null,receipt=null)
    try{val r=api.original(f.key);if(!active(g))return;m.value=m.value.copy(filingTrace=(m.value.filingTrace?.substringBefore("_get")?:"previous")+"_get"+r.code());val receipt=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
        val absent=receipt==null&&r.code()==404&&err(r)=="COLLECTION_ORIGINAL_NOT_FOUND"&&saved(prefix)==f
        m.value=m.value.copy(busy=false,receipt=receipt,absent=absent,issue=if(receipt==null&&!absent)"original"else null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(g))m.value=m.value.copy(busy=false,issue="original")}}
 fun recover(last:Boolean=false){val s=m.value;if(!live()||s.busy)return
    val f=runCatching{s.frozen?:if(last)saved(prefix+"_last")else saved(prefix)}.getOrNull()?:return;val g=generation;task=viewModelScope.launch{original(f,g)}}
 fun submit(){val s=m.value;val e=s.review?:return;val f=e.freeze()?:return;val body=e.body()?:return;val api=a?:return
    if(!live()||s.busy||s.stage!="review"||s.frozen!=null||s.owner!=e.owner)return
    val ok=runCatching{saved(prefix)==null&&ZylodApp.instance.securePrefs.edit().putString(prefix,ApiClient.json.encodeToString(FrozenFolder.serializer(),f)).commit()}.getOrDefault(false)
    if(!ok){m.value=s.copy(issue="storage");return}
    val g=generation;m.value=s.copy(busy=true,stage="receipt",frozen=f,review=null,receipt=null,issue=null)
    task=viewModelScope.launch{try{val r=api.file(f.key,body);if(!active(g))return@launch;m.value=m.value.copy(filingTrace="post"+r.code())
        val receipt=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
        if(receipt==null)original(f,g)else m.value=m.value.copy(busy=false,receipt=receipt)
    }catch(e:CancellationException){throw e}catch(e:Exception){if(active(g)){m.value=m.value.copy(filingTrace=if(e is java.io.IOException)"transport"else"response");original(f,g)}}}
 }
 fun finish(){val s=m.value;val f=s.frozen?:return;if(!live()||s.busy||s.receipt==null&&!s.absent)return
    val ok=runCatching{val existing=saved(prefix);require(existing==null||existing==f);val e=ZylodApp.instance.securePrefs.edit().remove(prefix)
        if(s.receipt!=null)e.putString(prefix+"_last",ApiClient.json.encodeToString(FrozenFolder.serializer(),f));e.commit()}.getOrDefault(false)
    if(!ok){m.value=s.copy(issue="storage");return}
    val id=s.receipt?.collectionId?.takeUnless{s.receipt.action=="delete"};enter(if(id==null)"collections"else"collection-detail",id)
 }
 fun back(){val s=m.value;if(!live()||s.busy)return
    if(s.frozen!=null){if(s.receipt!=null||s.absent)finish();return}
    when(s.stage){"review"->{val stage=when(s.review?.action){"create"->"create";"edit"->"edit";"remove"->"member";"add"->"pick";else->"contents"};m.value=s.copy(stage=stage,review=null,issue=null)}
       "edit","pick","member"->s.current?.id?.let{open(it)};"create","contents"->list();else->Unit}
 }
}
