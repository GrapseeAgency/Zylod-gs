package com.zylod.wholesale.ui.seller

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
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

@Serializable private data class EditLocal(val owner:String,val productId:String,val updated:String,val inventory:Int,val terms:EditTerms)
internal data class ReviewedEditUi(val busy:Boolean=true,val issue:String?=null,val current:EditCurrent?=null,val terms:EditTerms?=null,val step:String="main",val categories:List<Pair<String,String>> = emptyList(),
 val outdatedLocal:Boolean=false,val preview:EditPreview?=null,val key:EditKey?=null,val original:EditOriginal?=null,val absent:Boolean=false)
internal class ReviewedListingEditViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ReviewedEditUi());val state=m.asStateFlow();private var generation=0;private var token:String?=null;private var base="";private var id="";private var job:Job?=null;private var api:ListingEditApi?=null;private var pref=""
 private val store get()=ZylodApp.instance.securePrefs
 fun live()=token!=null&&token==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(i:Int)=i==generation&&live()
 fun leave(){generation++;job?.cancel();token=null;base="";api=null;pref="";m.value=ReviewedEditUi()}
 override fun onCleared(){leave();super.onCleared()}
 private fun reason(c:Int)=when(c){401->"login";403->"denied";404->"missing";409->"conflict";422->"terms";428->"review";429->"limit";else->"unconfirmed"}
 private fun errCode(r:retrofit2.Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject.word("code")}.getOrNull()
 private inline fun <reified T>read(k:String):T?=store.getString(pref+k,null)?.let{ApiClient.json.decodeFromString<T>(it)}
 private inline fun <reified T>save(k:String,x:T)=store.edit().putString(pref+k,ApiClient.json.encodeToString(kotlinx.serialization.serializer<T>(),x)).commit()
 fun enter(exact:String?,stage:String="main"){
    leave();val i=generation
    if(exact==null){m.value=ReviewedEditUi(busy=false,issue="select");return}
    if(!authorId(exact)||stage !in setOf("main","basic","terms","impact")){m.value=ReviewedEditUi(busy=false,issue="scope");return};id=exact
    val t=SessionManager.token()?:run{m.value=ReviewedEditUi(busy=false,issue="login");return};token=t
    job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(i!=generation||SessionManager.token()!=t)return@launch;base=b
       val wire=isolatedEditWire(b,t){active(i)};val p=wire.create(CurrentProfileApi::class.java).profile();if(!active(i))return@launch
       val owner=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data
       if(owner==null||owner.userType!="supplier"){m.value=ReviewedEditUi(busy=false,issue=if(owner!=null)"denied"else reason(p.code()));return@launch}
       pref="zylod_exact_edit_"+contactDigest(b,owner.id+"|"+exact);val a=wire.create(ListingEditApi::class.java);api=a
       val k=read<EditKey>("_pending");if(k!=null){require(k.valid()&&k.owner==owner.id&&k.productId==exact);original(i,a,k);return@launch}
       val r=a.current(exact);if(!active(i))return@launch;val c=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.ok(owner.id,exact)}?.data
       if(c==null){m.value=ReviewedEditUi(busy=false,issue=if(r.isSuccessful)"basis"else reason(r.code()));return@launch}
       val fresh=EditTerms.from(c)?:error("basis");val stamp=c.product.getValue("updatedAt").jsonPrimitive.content;val rev=c.product.getValue("inventoryRevision").jsonPrimitive.int
       val local=read<EditLocal>("_draft");require(local==null||local.owner==owner.id&&local.productId==exact);val stale=local!=null&&(local.updated!=stamp||local.inventory!=rev)
       val cats=a.categories();if(!active(i))return@launch;val roots=cats.body()?.takeIf{cats.isSuccessful&&it.success}?.data;val labels=mutableListOf<Pair<String,String>>();val seen=mutableSetOf<String>()
       fun visit(list:List<SupplierFormsCategoryNode>,parent:String){list.forEach{x->require(authorId(x.id)&&x.name.isNotBlank()&&seen.add(x.id));val path=(if(parent.isBlank())""else parent+" › ")+x.name;labels.add(x.id to path);visit(x.children,path)}}
       if(roots!=null)visit(roots,"")
       m.value=ReviewedEditUi(busy=false,current=c,terms=if(stale)fresh else local?.terms?:fresh,outdatedLocal=stale,step=if(stage=="impact")"main"else stage,categories=labels)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(i==generation)m.value=m.value.copy(busy=false,issue="unconfirmed")}}
 }
 fun discardStale(){val s=m.value;if(!live()||!s.outdatedLocal)return;val ok=runCatching{store.edit().remove(pref+"_draft").commit()}.getOrDefault(false);m.value=s.copy(outdatedLocal=!ok,issue=if(ok)null else "storage")}
 fun step(next:String){val s=m.value;if(!live()||s.busy||s.current==null||s.key!=null||s.outdatedLocal||next !in setOf("main","basic","terms"))return;m.value=s.copy(step=next,preview=null,issue=null)}
 fun update(d:EditTerms){val s=m.value;val c=s.current?:return;if(!live()||s.busy||s.key!=null||s.preview!=null||s.outdatedLocal)return;val v=EditLocal(c.ownerId,id,c.product.word("updatedAt")!!,c.product.getValue("inventoryRevision").jsonPrimitive.int,d)
    val ok=runCatching{save("_draft",v)}.getOrDefault(false);m.value=s.copy(terms=d,issue=if(ok)null else "storage")}
 private fun call(action:suspend(Int,ListingEditApi)->Unit){val a=api?:return;if(!live()||m.value.busy)return;val i=generation;m.value=m.value.copy(busy=true,issue=null);job=viewModelScope.launch{try{action(i,a)}catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,issue="unconfirmed")}}}
 fun review(){val s=m.value;val c=s.current?:return;val d=s.terms?:return;if(s.key!=null||s.outdatedLocal)return
    val b=d.body(c)?:run{m.value=s.copy(issue="terms");return}
    if(d==EditTerms.from(c)){m.value=s.copy(issue="unchanged");return}
    call{i,a->val r=a.preview(id,b);if(!active(i))return@call;val v=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.ok(c,b)}?.data
      m.value=if(v==null)m.value.copy(busy=false,issue=if(r.isSuccessful)"basis"else reason(r.code()))else m.value.copy(busy=false,step="impact",preview=v)}}
 private suspend fun original(i:Int,a:ListingEditApi,k:EditKey){
   m.value=m.value.copy(busy=true,step="original",key=k,preview=null,original=null,absent=false)
   try{val r=a.original(k.productId,k.key);if(!active(i))return;val x=r.body()?.takeIf{r.isSuccessful&&it.success&&k.matches(it.data)}?.data
      val none=x==null&&r.code()==404&&errCode(r)=="EDIT_ORIGINAL_NOT_FOUND"
      m.value=m.value.copy(busy=false,original=x,absent=none,issue=if(x==null&&!none)"original"else null)
   }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,issue="original")}}
 fun recover(){val k=m.value.key?:return;call{i,a->original(i,a,k)}}
 fun confirm(){val s=m.value;val c=s.current?:return;val p=s.preview?:return;val b=s.terms?.body(c)?:return;if(s.key!=null||s.step!="impact"||!p.ok(c,b))return
    call{i,a->val k=EditKey.from(p);if(!runCatching{!store.contains(pref+"_pending")&&save("_pending",k)}.getOrDefault(false)){m.value=m.value.copy(busy=false,issue="storage");return@call}
       m.value=m.value.copy(key=k,preview=null,step="original");val result=try{a.file(id,k.key,k.revision,b).code()}catch(e:CancellationException){throw e}catch(_:Exception){null}
       if(active(i)){original(i,a,k);if(active(i)&&m.value.absent&&result!=null&&result>=400)m.value=m.value.copy(issue=reason(result))}}}
 fun finish(){val s=m.value;val k=s.key?:return;if(!live()||s.busy||s.original==null&&!s.absent)return
    val ok=runCatching{require(read<EditKey>("_pending")==k);store.edit().remove(pref+"_pending").apply{if(s.original!=null)remove(pref+"_draft")}.commit()}.getOrDefault(false)
    if(ok)enter(id)else m.value=s.copy(issue="storage")}
}
