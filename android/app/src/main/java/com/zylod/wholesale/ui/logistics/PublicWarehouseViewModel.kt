package com.zylod.wholesale.ui.logistics

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ServerConfig
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal enum class FacilityView { DIRECTORY,FILTER,DETAIL }
internal enum class FacilityIssue { NONE,FIRST,NEXT,CHANGED,DETAIL,REMOVED }
internal data class FacilityState(val query:String="",val district:String?=null,val shelf:FacilityShelf=FacilityShelf(),val view:FacilityView=FacilityView.DIRECTORY,
    val busy:Boolean=true,val issue:FacilityIssue=FacilityIssue.NONE,val selected:PublicFacility?=null)

internal class PublicWarehouseViewModel(private val context:Context):ViewModel(){
    private val feed=MutableStateFlow(FacilityState())
    val state=feed.asStateFlow()
    private var job:Job?=null;private var generation=0
    private var selected:FacilitySlice?=null
    private var origin:String?=null
    private var api:PublicWarehouseApi?=null
    private suspend fun service():PublicWarehouseApi{
        val base=ServerConfig.resolve(context).trimEnd('/')
        if(base!=origin){val new=publicWarehouseApi(base);api=new;val previous=origin;origin=base
            if(previous!=null)throw DirectoryMoved()}
        return requireNotNull(api)
    }
    private class DirectoryMoved:Exception()
    fun reset(query:String="",district:String?=null){first(query.take(120),district?.trim()?.takeIf{it.isNotEmpty()}?.take(60))}
    fun search(s:String){if(s!=feed.value.query)first(s.take(120),null,wait=true)}
    fun filter(){feed.update{it.copy(view=FacilityView.FILTER,selected=null)}}
    fun apply(d:String?){first(feed.value.query,d)}
    fun back(){if(feed.value.view==FacilityView.DETAIL){first(feed.value.query,feed.value.district);return};feed.update{it.copy(view=FacilityView.DIRECTORY,selected=null)}}
    fun retry(){when(feed.value.issue){FacilityIssue.NEXT->more();FacilityIssue.DETAIL->selected?.let{detail(it)};else->first(feed.value.query,feed.value.district)}}
    fun more(){val s=feed.value;if(s.busy||s.shelf.next==null||s.view!=FacilityView.DIRECTORY)return;read(s.query,s.district,s.shelf.next)}
    private fun first(q:String,d:String?,changed:Boolean=false,wait:Boolean=false){selected=null;feed.value=FacilityState(query=q,district=d,issue=if(changed)FacilityIssue.CHANGED else FacilityIssue.NONE);read(q,d,null,wait,changed)}
    private fun read(q:String,d:String?,from:String?,wait:Boolean=false,changed:Boolean=false){
        val g=++generation;job?.cancel();feed.update{it.copy(busy=true,issue=if(changed)FacilityIssue.CHANGED else FacilityIssue.NONE)}
        job=viewModelScope.launch{
            try{
                if(wait)delay(280)
                val r=service().page(q.trim().ifEmpty{null},d,from,25);if(g!=generation)return@launch
                if(from!=null&&r.code()==400){first(q,d,changed=true);return@launch}
                val next=r.body()?.takeIf{r.isSuccessful}?.let{feed.value.shelf.add(it,d,from,25)}
                if(next==null&&r.isSuccessful&&from!=null){first(q,d,changed=true);return@launch}
                requireNotNull(next);feed.update{it.copy(shelf=next,busy=false)}
            }catch(e:CancellationException){throw e}catch(_:DirectoryMoved){if(g==generation)first(q,d,changed=true)}
            catch(_:Exception){if(g==generation)feed.update{it.copy(busy=false,issue=if(from==null)FacilityIssue.FIRST else FacilityIssue.NEXT)}}
        }
    }
    fun detail(ref:FacilitySlice){
        val s=feed.value;if(ref !in s.shelf.rows)return
        val g=++generation;job?.cancel();selected=ref
        feed.update{it.copy(view=FacilityView.DETAIL,selected=null,busy=true,issue=FacilityIssue.NONE)}
        job=viewModelScope.launch{
            try{val r=service().page(s.query.trim().ifEmpty{null},s.district,ref.from,25);if(g!=generation)return@launch
                if(r.code()==400){feed.update{it.copy(busy=false,issue=FacilityIssue.REMOVED)};return@launch}
                val page=requireNotNull(r.body()?.takeIf{r.isSuccessful&&it.valid(s.district,ref.from,25)})
                val row=page.data.singleOrNull{it.id==ref.row.id&&it.supplierId==ref.row.supplierId}
                feed.update{it.copy(selected=row,busy=false,issue=if(row==null)FacilityIssue.REMOVED else FacilityIssue.NONE)}
            }catch(e:CancellationException){throw e}catch(_:DirectoryMoved){if(g==generation)first(s.query,s.district,changed=true)}
            catch(_:Exception){if(g==generation)feed.update{it.copy(busy=false,issue=FacilityIssue.DETAIL)}}
        }
    }
}
