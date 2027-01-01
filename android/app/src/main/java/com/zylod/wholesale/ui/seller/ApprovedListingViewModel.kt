package com.zylod.wholesale.ui.seller

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import com.zylod.wholesale.ui.suppliercore.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import okhttp3.MultipartBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File
import java.util.UUID

internal data class PublicMediaSelection(val file:File,val mime:String,val size:Long)
internal data class ListingUi(val owner:String?=null,val gate:AuthorGate?=null,val draft:ListingDraft=ListingDraft(),val step:String="landing",val categories:List<Pair<String,String>> = emptyList(),
 val preview:AuthorPreview?=null,val selected:PublicMediaSelection?=null,val pendingAsset:AssetKey?=null,val savedAsset:ApprovedAsset?=null,val absentAsset:Boolean=false,
 val pending:ListingKey?=null,val original:ListingOriginal?=null,val absent:Boolean=false,val busy:Boolean=true,val issue:String?=null,val fields:List<String> = emptyList())
internal class ApprovedListingViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ListingUi());val state=m.asStateFlow();private var g=0;private var t:String?=null;private var base="";private var task:Job?=null;private var api:ListingAuthorApi?=null;private var slot=""
 init{val dir=File(ctx.cacheDir,"approved-listing-selection");val cutoff=System.currentTimeMillis()-24*60*60*1000L
   dir.listFiles()?.filter{it.isFile&&it.name.startsWith("pick-")&&it.name.endsWith(".tmp")&&it.lastModified()<cutoff}?.forEach{it.delete()}}
 private val prefs get()=ZylodApp.instance.securePrefs
 fun live()=t!=null&&t==SessionManager.token()&&base.isNotEmpty()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(i:Int)=g==i&&live()
 private fun drop(){m.value.selected?.file?.delete()}
 fun leave(){g++;task?.cancel();drop();t=null;base="";api=null;slot="";m.value=ListingUi()}
 override fun onCleared(){leave();super.onCleared()}
 private fun problem(code:Int)=when(code){401->"login";403->"approval";404->"missing";409->"changed";422->"terms";428->"review";429->"throttle";else->"read"}
 private inline fun <reified T>stored(k:String):T?=prefs.getString(slot+k,null)?.let{ApiClient.json.decodeFromString<T>(it)}
 private inline fun <reified T>save(k:String,x:T)=prefs.edit().putString(slot+k,ApiClient.json.encodeToString(kotlinx.serialization.serializer<T>(),x)).commit()
 private fun code(r:retrofit2.Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 private fun work(fn:suspend(Int,ListingAuthorApi)->Unit){val a=api?:return;if(!live()||m.value.busy)return;val i=g;m.value=m.value.copy(busy=true,issue=null);task=viewModelScope.launch{try{fn(i,a)}catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,issue="read")}}}
 fun enter(initial:String="landing"){
    leave();val i=g;val token=SessionManager.token()?:run{m.value=ListingUi(busy=false,issue="login");return};t=token
    if(initial !in setOf("landing","basics","media","variants","tiers","specs")){m.value=ListingUi(busy=false,issue="scope");return}
    task=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(i!=g||token!=SessionManager.token())return@launch;base=b
       val w=isolatedEditWire(b,token){active(i)};val rp=w.create(CurrentProfileApi::class.java).profile();if(!active(i))return@launch
       val o=rp.body()?.takeIf{rp.isSuccessful&&it.success&&it.data.valid()}?.data?:run{m.value=ListingUi(issue=problem(rp.code()),busy=false);return@launch}
       if(o.userType!="supplier"){m.value=ListingUi(issue="approval",busy=false);return@launch}
       slot="zylod_approved_listing_"+contactDigest(b,o.id);val a=w.create(ListingAuthorApi::class.java);api=a;m.value=m.value.copy(owner=o.id)
       val f=stored<ListingKey>("_filing");val asset=stored<AssetKey>("_asset")
       require(f==null||f.valid()&&f.owner==o.id);require(asset==null||asset.valid()&&asset.owner==o.id)
       if(f!=null){filingOriginal(i,a,f);return@launch}
       val d=stored<ListingDraft>("_draft")?:ListingDraft();m.value=m.value.copy(draft=d)
       if(asset!=null){assetOriginal(i,a,asset);return@launch}
       val r=a.gate();if(!active(i))return@launch
       val gate=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()&&it.data.ownerId==o.id}?.data
       if(gate==null){m.value=m.value.copy(issue=problem(r.code()),busy=false);return@launch}
       val cats=a.categories();if(!active(i))return@launch
       val bag=mutableListOf<Pair<String,String>>();val seen=mutableSetOf<String>()
       fun add(nodes:List<SupplierFormsCategoryNode>,parent:String){for(n in nodes){require(authorId(n.id)&&n.name.isNotBlank()&&seen.add(n.id));val label=if(parent.isBlank())n.name else parent+" › "+n.name;bag.add(n.id to label);add(n.children,label)}}
       val tree=cats.body()?.takeIf{cats.isSuccessful&&it.success}?.data;if(tree==null){m.value=m.value.copy(issue="categories",busy=false);return@launch};add(tree,"")
       m.value=m.value.copy(gate=gate,busy=false,step=initial,categories=bag)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(i==g)m.value=m.value.copy(busy=false,issue="read")}}
 }
 fun step(name:String){val s=m.value;if(!live()||s.busy||s.gate==null||s.pending!=null||s.pendingAsset!=null||name !in setOf("landing","basics","media","variants","tiers","specs"))return
    drop();m.value=s.copy(step=name,preview=null,selected=null,fields=emptyList(),issue=null)}
 fun change(d:ListingDraft){val s=m.value;if(!live()||s.busy||s.gate==null||s.pending!=null||s.pendingAsset!=null||s.preview!=null)return
    val ok=runCatching{save("_draft",d)}.getOrDefault(false);m.value=s.copy(draft=d,issue=if(ok)null else "draft",fields=emptyList())}
 fun saveAndAdvance(){val s=m.value;if(!live()||s.busy||s.gate==null||s.step!="landing")return;change(s.draft);if(m.value.issue==null)step("basics")}
 fun review(){val s=m.value;val gate=s.gate?:return;val b=runCatching{s.draft.body(gate.ownerId,gate.supplier.id)}.getOrNull()
    if(b==null){m.value=s.copy(issue="fields",fields=s.draft.issues().keys.toList());return}
    work{i,a->val r=a.preview(b);if(!active(i))return@work;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(gate,b)}?.data
    m.value=if(p==null)m.value.copy(busy=false,issue=problem(r.code()))else m.value.copy(busy=false,preview=p,step="review")}}
 private suspend fun filingOriginal(i:Int,a:ListingAuthorApi,f:ListingKey){
    m.value=m.value.copy(pending=f,step="receipt",busy=true,original=null,absent=false,preview=null)
    try{val r=a.original(f.key);if(!active(i))return;val got=r.body()?.takeIf{r.isSuccessful&&f.matches(it)};val none=got==null&&r.code()==404&&code(r)=="LISTING_ORIGINAL_NOT_FOUND"
       m.value=m.value.copy(busy=false,original=got,absent=none,issue=if(got==null&&!none)"original"else null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,issue="original")}}
 fun confirm(){val s=m.value;val p=s.preview?:return;val gate=s.gate?:return
    val b=s.draft.body(gate.ownerId,gate.supplier.id)?:return;if(!p.valid(gate,b)||s.step!="review"||s.pending!=null||s.pendingAsset!=null)return
    work{i,a->val f=ListingKey.from(p);if(!runCatching{!prefs.contains(slot+"_filing")&&save("_filing",f)}.getOrDefault(false)){m.value=m.value.copy(busy=false,issue="storage");return@work}
       m.value=m.value.copy(pending=f,original=null,step="receipt",preview=null);val outcome=try{a.file(f.key,f.revision,b).code()}catch(e:CancellationException){throw e}catch(_:Exception){null}
       if(active(i)){filingOriginal(i,a,f);if(active(i)&&m.value.absent&&outcome!=null&&outcome>=400)m.value=m.value.copy(issue=problem(outcome))}}}
 fun recover(){val s=m.value;work{i,a->when{ s.pending!=null->filingOriginal(i,a,s.pending);s.pendingAsset!=null->assetOriginal(i,a,s.pendingAsset);else->m.value=m.value.copy(busy=false)}}}
 fun finish(){val s=m.value;val key=s.pending?:return;if(!live()||s.busy||s.original==null&&!s.absent)return
    val ok=runCatching{if(stored<ListingKey>("_filing")!=key)false else prefs.edit().remove(slot+"_filing").apply{if(s.original!=null)remove(slot+"_draft")}.commit()}.getOrDefault(false)
    if(ok)enter()else m.value=s.copy(issue="storage")}
 fun picked(uri:Uri?){if(uri==null)return;val s=m.value;if(s.step!="media"||s.gate==null||s.pending!=null||s.pendingAsset!=null)return;drop()
    work{i,_->val tmp=withContext(Dispatchers.IO){val mime=ctx.contentResolver.getType(uri).orEmpty();val max=maxAssetSize(mime);require(max>0&&uri.scheme=="content")
       val dir=File(ctx.cacheDir,"approved-listing-selection").apply{mkdirs()};val f=File.createTempFile("pick-",".tmp",dir)
       try{var n=0L;ctx.contentResolver.openInputStream(uri)?.use{input->f.outputStream().use{out->val b=ByteArray(65536);while(true){val k=input.read(b);if(k<0)break;n+=k;require(n<=max);out.write(b,0,k)}}}?:error("selection");require(n>0);PublicMediaSelection(f,mime,n)}catch(e:Throwable){f.delete();throw e}}
       if(!active(i)){tmp.file.delete();return@work};m.value=m.value.copy(busy=false,selected=tmp,issue=null)}}
 fun cancelPick(){if(m.value.busy)return;drop();m.value=m.value.copy(selected=null)}
 private suspend fun assetOriginal(i:Int,a:ListingAuthorApi,f:AssetKey){
    m.value=m.value.copy(pendingAsset=f,step="media",busy=true,selected=null,absentAsset=false,savedAsset=null)
    try{val r=a.asset(f.key);if(!active(i))return;val got=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data)}?.data
       val none=got==null&&r.code()==404&&code(r)=="PUBLIC_ASSET_ORIGINAL_NOT_FOUND";m.value=m.value.copy(busy=false,savedAsset=got,absentAsset=none,issue=if(got==null&&!none)"original"else null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,issue="original")}}
 fun upload(){val s=m.value;val media=s.selected?:return;val gate=s.gate?:return;if(s.step!="media"||s.pending!=null||s.pendingAsset!=null)return
    work{i,a->val f=AssetKey(gate.ownerId,gate.supplier.id,UUID.randomUUID().toString(),media.mime,media.size)
       if(!f.valid()||!runCatching{!prefs.contains(slot+"_asset")&&save("_asset",f)}.getOrDefault(false)){m.value=m.value.copy(busy=false,issue="storage");return@work}
       m.value=m.value.copy(pendingAsset=f,selected=null);try{val ext=when(media.mime){"image/png"->"png";"image/jpeg"->"jpg";"image/webp"->"webp";"video/mp4"->"mp4";else->"webm"}
         a.upload(f.key,"true",MultipartBody.Part.createFormData("file","catalog."+ext,media.file.asRequestBody(media.mime.toMediaType())))
       }catch(e:CancellationException){throw e}catch(_:Exception){}finally{media.file.delete()}
       if(active(i))assetOriginal(i,a,f)}}
 fun finishAsset(attach:Boolean){val s=m.value;val f=s.pendingAsset?:return;val x=s.savedAsset;if(!live()||s.busy||attach&&x==null||x==null&&!s.absentAsset)return
   val draft=if(attach&&x!=null)s.draft.copy(media=(s.draft.media+x).distinctBy{it.assetId})else s.draft
   val ok=runCatching{require(stored<AssetKey>("_asset")==f);prefs.edit().remove(slot+"_asset").putString(slot+"_draft",ApiClient.json.encodeToString(ListingDraft.serializer(),draft)).commit()}.getOrDefault(false)
   if(ok)enter("media")else m.value=s.copy(issue="storage")}
}
