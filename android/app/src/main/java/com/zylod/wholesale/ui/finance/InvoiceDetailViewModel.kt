package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

internal data class DocumentState(val loading:Boolean=false,val error:Int?=null,val record:CommercialDocument?=null)
internal class InvoiceDetailViewModel(private val context:Context,private val receipt:Boolean=false):ViewModel(){
    private val mutable=MutableStateFlow(DocumentState(loading=true))
    val state=mutable.asStateFlow()
    private var job:Job?=null
    // The file picker may rotate the activity. Only a memory-held reviewed
    // document is exportable; no credential or commercial row enters a Bundle.
    private var pendingExport:Pair<String,StatementPdfPayload>?=null
    private var recordSession:String?=null
    private var recordOrigin:String?=null;private var exportOrigin:String?=null
    fun isCurrent(doc:CommercialDocument):Boolean =
        mutable.value.record===doc && recordSession!=null && recordSession==SessionManager.token() && recordOrigin!=null && recordOrigin==ServerConfig.cached(context)
    fun beginExport(pdf:StatementPdfPayload):Boolean{
        val token=SessionManager.token()?:return false
        if(!isCurrent(pdf.document))return false
        pendingExport=token to pdf;exportOrigin=recordOrigin;return true
    }
    fun takeExport(reference:String,supplier:Boolean):Pair<String,StatementPdfPayload>?{
        val request=pendingExport;val origin=exportOrigin;pendingExport=null;exportOrigin=null
        return request?.takeIf{origin!=null && origin==ServerConfig.cached(context) && it.first==SessionManager.token() && it.second.document.matches(reference,supplier)}
    }
    fun load(reference:String,supplier:Boolean){
        job?.cancel()
        recordSession=null;recordOrigin=null
        val token=SessionManager.token()
        if(pendingExport?.let{it.first!=token || !it.second.document.matches(reference,supplier)}==true)pendingExport=null
        if(reference.isBlank() || token==null){mutable.value=DocumentState(error=if(reference.isBlank())404 else 401);return}
        mutable.value=DocumentState(loading=true)
        job=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context)
                val api=reviewedOwnerWire(base,token){token==SessionManager.token() && base==ServerConfig.cached(context)}.create(CommercialStatementReads::class.java)
                val scope=if(supplier)"supplier" else "purchases"
                val res=if(receipt)api.commercialReceipt(reference,scope) else api.commercialStatement(reference,scope)
                if(token!=SessionManager.token() || ServerConfig.cached(context)?.let{it!=base}==true){load(reference,supplier);return@launch}
                val envelope=res.body()
                val doc=envelope?.data?.takeIf{res.isSuccessful && envelope.success && it.matches(reference,supplier)}
                recordSession=if(doc==null)null else token;recordOrigin=if(doc==null)null else base
                mutable.value=if(doc==null)DocumentState(error=if(res.isSuccessful)502 else res.code())else DocumentState(record=doc)
            }catch(e:CancellationException){throw e}catch(_:Exception){mutable.value=DocumentState(error=0)}
        }
    }
}

/**
 * Tiny query-string reader (the RouteOwnership.queryParam shape, mirrored
 * locally so the ui/finance screens never depend on the nav package).
 */
object RouteQueryHelper {
    fun queryParam(query: String, name: String): String =
        query.split('&')
            .firstOrNull { it.substringBefore('=') == name }
            ?.substringAfter('=', "")
            ?.let { android.net.Uri.decode(it) }
            .orEmpty()
}
