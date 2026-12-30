package com.zylod.wholesale.ui.reviews

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal enum class ArchiveFailure{Select,Missing,Unavailable,RateLimited,Changed}
internal data class ReviewArchiveUi(val product:ReviewedProduct?=null,val origin:String?=null,val choices:ReviewChoices=ReviewChoices(),
    val rows:List<NativeReviewRoot> = emptyList(),val summary:NativeReviewSummary?=null,val matched:Int?=null,val next:String?=null,
    val loading:Boolean=false,val appending:Boolean=false,val failure:ArchiveFailure?=null,val moreFailure:ArchiveFailure?=null)
internal class ProductReviewArchiveViewModel(private val context:Context,private val key:String?):ViewModel(){
    private val _ui=MutableStateFlow(ReviewArchiveUi());val ui=_ui.asStateFlow()
    private var job:Job?=null;private var generation=0
    fun refresh()=read(_ui.value.choices,false)
    fun choose(c:ReviewChoices){if(c!=_ui.value.choices)read(c,false)}
    fun next(){if(!_ui.value.loading&&!_ui.value.appending && _ui.value.next!=null)read(_ui.value.choices,true)}
    private fun read(c:ReviewChoices,append:Boolean){
        val request=++generation;job?.cancel()
        if(key.isNullOrBlank()){_ui.value=ReviewArchiveUi(failure=ArchiveFailure.Select);return}
        val prev=_ui.value
        if(append)_ui.update{it.copy(appending=true,moreFailure=null)} else _ui.value=ReviewArchiveUi(choices=c,loading=true)
        job=viewModelScope.launch{
            fun failed(f:ArchiveFailure){
                if(request!=generation)return
                if(append)_ui.update{it.copy(appending=false,moreFailure=f)} else _ui.update{it.copy(loading=false,failure=f)}
            }
            try{
                val base=ServerConfig.resolve(context)
                val api=ApiClient.retrofit(base).create(NativeReviewArchiveApi::class.java)
                if(append && base!=prev.origin){read(c,false);return@launch}
                val p=if(append)prev.product else {
                    val prod=api.product(key)
                    if(prod.code()==404){failed(ArchiveFailure.Missing);return@launch}
                    if(prod.code()==429){failed(ArchiveFailure.RateLimited);return@launch}
                    prod.body()?.takeIf{prod.isSuccessful && it.success}?.let{verifiedReviewProduct(key,it.data)}
                }?:run{failed(ArchiveFailure.Unavailable);return@launch}
                val response=api.reviews(requireNotNull(p.id),c.params(if(append)prev.next else null))
                if(request!=generation)return@launch
                if(!response.isSuccessful){failed(when(response.code()){400->ArchiveFailure.Changed;404->ArchiveFailure.Missing;429->ArchiveFailure.RateLimited;else->ArchiveFailure.Unavailable});return@launch}
                val window=reviewArchivePage(response.body(),c)?:run{failed(ArchiveFailure.Unavailable);return@launch}
                if(append && (window.next!=null && window.next==prev.next || window.roots.any{r->prev.rows.any{it.id==r.id}})){failed(ArchiveFailure.Changed);return@launch}
                _ui.value=ReviewArchiveUi(p,base,c,if(append)prev.rows+window.roots else window.roots,window.summary,window.matchCount,window.next)
            }catch(e:CancellationException){throw e}catch(_:Exception){failed(ArchiveFailure.Unavailable)}
        }
    }
}
