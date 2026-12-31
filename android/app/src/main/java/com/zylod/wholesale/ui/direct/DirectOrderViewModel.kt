package com.zylod.wholesale.ui.direct

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.address.addressVersion
import com.zylod.wholesale.ui.checkout.*
import com.zylod.wholesale.ui.paychoice.*
import com.zylod.wholesale.ui.shipping.checkedAddressBook
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Retrofit
import java.util.UUID

internal enum class DirectIssue { LOGIN, ROLE, ROUTE, READ, CHANGED, ADDRESS, QUOTE, PAYMENT, PENDING, UNKNOWN, MISSING, CONFLICT, REJECTED, DISK }
internal data class DirectUi(val busy:Boolean=true,val issue:DirectIssue?=null,val product:ReviewedDirectProduct?=null,
    val reviewed:Boolean=false,val addresses:List<AddressDto> = emptyList(),val address:AddressDto?=null,
    val rates:List<CheckoutQuoteOption> = emptyList(),val quoted:Boolean=false,val rate:DirectFreight?=null,
    val separate:Boolean=false,val method:Choice?=null,val paymentBasis:PaymentBasis?=null,
    val pending:Boolean=false,val order:CheckoutCreatedOrder?=null,val scope:String=""){
    val basis:PaymentBasis? get() {
        val item=product?.line ?:return null
        if(!reviewed||address==null||!quoted||((rate==null)!=separate))return null
        val addr=DirectAddress(address.id?:return null,address.revision?:return null)
        val context=directBody(item,addr,"cod",rate,separate)?:return null // fingerprint only, never submitted
        val goods=directGoods(item.quantity,item.expectedUnitPrice)?:return null
        val payable=directMaximum(goods,if(separate)0.0 else rate?.price)?.toDouble()?:return null
        return PaymentBasis(context,payable,separate,scope)
    }
    val ready:Boolean get()=!busy&&!pending && order==null&&method!=null&&basis!=null&&basis==paymentBasis
}
internal class DirectOrderViewModel(private val ctx:Context,query:String):ViewModel() {
    private val entry=DirectEntry.parse(query)
    private val _s=MutableStateFlow(DirectUi());val state=_s.asStateFlow()
    private val journal=DirectJournal(ctx)
    private var owner="";private var base="";private var token:String?=null;private var wire:Retrofit?=null
    private var seq=0;private var task:Job?=null;private var stored:DirectFiling?=null
    private fun current(g:Int)=seq==g && token!=null && token==SessionManager.token() && ServerConfig.cached(ctx)?.trimEnd('/')==base
    fun sessionCurrent()=current(seq)
    private fun fail(i:DirectIssue){_s.value=DirectUi(busy=false,issue=i)}
    private suspend fun product(api:Retrofit):ReviewedDirectProduct? {
        val e=entry?:return null
        val resp=api.create(NativeSampleFilingApi::class.java).listing(e.product)
        if(!resp.isSuccessful||resp.body()?.success!=true)return null
        val raw=resp.body()?.data?:return null
        val p=ApiClient.json.decodeFromJsonElement(ProductDetailDto.serializer(),raw)
        if(p.id!=e.product)return null
        val line=reviewedPdpLine(p,raw,e.quantity,e.variant)?:return null
        return ReviewedDirectProduct(line,p.weightKg,p.moq,com.zylod.wholesale.util.resolveImageUrl(p.thumbnailUrl,base))
    }
    private suspend fun addresses(api:Retrofit):List<AddressDto> {
        val r=api.create(AddressesApi::class.java).list()
        return checkedAddressBook(owner,r.body()?.takeIf{r.isSuccessful&&it.success}?.data)?:error("address read")
    }
    private suspend fun quotes(api:Retrofit,p:ReviewedDirectProduct,a:AddressDto):List<CheckoutQuoteOption> {
        val weight=directWeight(p.line.quantity,p.weightKg)?:return emptyList()
        val district=a.district?.takeIf{it.isNotBlank()}?:return emptyList()
        val sub=directGoods(p.line.quantity,p.line.expectedUnitPrice)?:error("basis")
        val r=api.create(CheckoutApi::class.java).quote(district,weight.toPlainString(),sub.toPlainString())
        val q=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?:error("rates unavailable")
        require(q.size==q.distinctBy{it.methodId}.size&&q.all{directQuote(it)!=null});return q
    }
    fun open(){if(wire==null || !sessionCurrent())load()}
    fun rebind(){ seq++;task?.cancel();task=null;stored=null;wire=null;_s.value=DirectUi();load() }
    fun load() {
        if(task?.isActive==true)return
        val g=++seq;val t=SessionManager.token();token=t;stored=null;wire=null;owner="";base="";_s.value=DirectUi()
        if(t==null){fail(DirectIssue.LOGIN);return}
        task=viewModelScope.launch{
            try {
                val b=ServerConfig.resolve(ctx).trimEnd('/');if(seq!=g||SessionManager.token()!=t)return@launch
                base=b;val api=pinnedPaymentWire(b,t);val res=api.create(ProfileApi::class.java).me()
                if(!current(g))return@launch
                if(res.code()==401){fail(DirectIssue.LOGIN);return@launch}
                val me=res.body()?.takeIf{res.isSuccessful&&it.success}?.data?:error("identity")
                if(me.userType!="buyer"||me.id.isBlank()){fail(DirectIssue.ROLE);return@launch}
                wire=api;owner=me.id;val scope=checkoutAttemptScope(b,owner)
                val past=try{journal.load(scope)}catch(_:Exception){if(current(g))fail(DirectIssue.DISK);return@launch}
                if(!current(g))return@launch
                if(past!=null){stored=past;_s.value=DirectUi(busy=false,pending=true,issue=DirectIssue.PENDING,scope=scope);return@launch}
                val e=entry?:run{fail(DirectIssue.ROUTE);return@launch}
                val p=product(api)?:run{if(current(g))fail(DirectIssue.CHANGED);return@launch}
                val rows=addresses(api);if(!current(g))return@launch
                val prior=e.handoff?.let{DirectHandoffs.get(it,scope)}
                val changed=e.handoff!=null && prior?.sameReview(p.line)!=true
                _s.value=DirectUi(busy=false,product=p,addresses=rows,scope=scope,issue=if(changed)DirectIssue.CHANGED else null)
            }catch(e:CancellationException){throw e}catch(_:Exception){if(seq==g)fail(DirectIssue.READ)}
        }
    }
    fun review(){val s=_s.value;if(!s.busy&&sessionCurrent()&&s.product!=null&&!s.pending)_s.value=s.copy(reviewed=true,issue=null)}
    fun address(a:AddressDto) {
        val s=_s.value;val p=s.product?:return;val api=wire?:return;val g=seq
        if(!current(g)||s.busy||!s.reviewed||a !in s.addresses||a.userId!=owner||!addressVersion.matches(a.revision.orEmpty()))return
        val next=s.copy(busy=true,address=a,quoted=false,rate=null,rates=emptyList(),separate=false,method=null,paymentBasis=null,issue=null)
        _s.value=next;task=viewModelScope.launch{try{
            val q=quotes(api,p,a);if(current(g))_s.value=next.copy(busy=false,rates=q,quoted=true)
        }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))_s.value=next.copy(busy=false,issue=DirectIssue.QUOTE)}}
    }
    fun freight(q:CheckoutQuoteOption?) {
        val s=_s.value;if(!sessionCurrent()||s.busy||!s.quoted||q!=null&&q !in s.rates)return
        _s.value=s.copy(rate=q?.let(::directQuote),separate=q==null,method=null,paymentBasis=null,issue=null)
    }
    fun payment(c:Choice,b:PaymentBasis){val s=_s.value;if(sessionCurrent()&&!s.busy&&s.basis==b)_s.value=s.copy(method=c,paymentBasis=b,issue=null)}
    fun submit(){
        val s=_s.value;val api=wire?:return;val b=s.basis?:return;val g=seq
        val p=s.product?:return;val a=s.address?:return;val m=s.method?:return
        if(!s.ready||!current(g))return
        _s.value=s.copy(busy=true,issue=null)
        task=viewModelScope.launch{try{
            val now=product(api)
            if(!current(g))return@launch
            if(now==null||!now.line.sameReview(p.line)||now.weightKg!=p.weightKg||now.minimum!=p.minimum){
                _s.value=DirectUi(busy=false,product=now,addresses=s.addresses,scope=s.scope,issue=DirectIssue.CHANGED);return@launch
            }
            val rows=addresses(api);if(!current(g))return@launch
            if(rows.none{it==a}){_s.value=DirectUi(busy=false,product=now,addresses=rows,scope=s.scope,reviewed=true,issue=DirectIssue.ADDRESS);return@launch}
            if(s.rate!=null){
                val q=quotes(api,now,a);if(!current(g))return@launch
                if(q.none{directQuote(it)==s.rate}){_s.value=s.copy(busy=false,rate=null,rates=q,method=null,paymentBasis=null,issue=DirectIssue.QUOTE);return@launch}
            }
            val r=api.create(OrdinaryChoicesApi::class.java).methods()
            if(!current(g))return@launch
            val methods=checkedOptions(owner,r.body()?.takeIf{r.isSuccessful&&it.success}?.data)
            if(!eligible(m,methods,b)){_s.value=s.copy(busy=false,method=null,paymentBasis=null,issue=DirectIssue.PAYMENT);return@launch}
            val body=directBody(now.line,DirectAddress(a.id?:error("address"),a.revision?:error("revision")),m.wire,s.rate,s.separate)?:error("body")
            val f=DirectFiling(UUID.randomUUID().toString(),body)
            if(!journal.reserve(s.scope,f)){if(current(g))fail(DirectIssue.DISK);return@launch}
            if(!current(g))return@launch
            stored=f;_s.value=DirectUi(busy=true,pending=true,scope=s.scope)
            send(api,g,s.scope,f,lookup=false)
        }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))_s.update{it.copy(busy=false,issue=if(it.pending)DirectIssue.UNKNOWN else DirectIssue.READ)}}}
    }
    fun recover(){
        val s=_s.value;val f=stored?:return;val api=wire?:return;val g=seq
        if(s.busy||!s.pending||!current(g))return
        _s.value=s.copy(busy=true,issue=null)
        task=viewModelScope.launch{try{send(api,g,s.scope,f,lookup=true)}
            catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))_s.update{it.copy(busy=false,issue=DirectIssue.UNKNOWN)}}}
    }
    private suspend fun send(api:Retrofit,g:Int,scope:String,f:DirectFiling,lookup:Boolean){
        val port=api.create(DirectOrderApi::class.java);val raw=f.body.toRequestBody("application/json".toMediaType())
        val response=if(lookup)port.receipt(f.key,raw) else port.submit(f.key,raw)
        if(!current(g))return
        val status=response.code();val receipt=response.body()?.takeIf{response.isSuccessful&&it.success}?.data
        val m=ApiClient.json.parseToJsonElement(f.body).jsonObject.getValue("paymentMethod").jsonPrimitive.content
        if(receipt!=null && (if(lookup)status==200 else status in setOf(200,201)) &&
            originalReceiptMatches(receipt.orderId,receipt.orderNumber,receipt.totalAmount,receipt.shippingFee,receipt.paymentMethod,m)){
            val cleared=journal.release(scope,f);if(!current(g))return
            if(!cleared){_s.value=DirectUi(busy=false,pending=true,scope=scope,issue=DirectIssue.DISK);return}
            stored=null;_s.value=DirectUi(busy=false,scope=scope,order=receipt);return
        }
        val rejection=response.errorBody()?.string()?.let{runCatching{ApiClient.json.decodeFromString(CheckoutErrorDto.serializer(),it)}.getOrNull()}
        if(!lookup && checkoutDefinitiveRejection(status,rejection?.error) && journal.release(scope,f)){
            if(current(g)){stored=null;fail(DirectIssue.REJECTED)};return
        }
        if(!current(g))return
        val problem=when{status==401->DirectIssue.LOGIN;lookup&&status==404&&rejection?.code=="CHECKOUT_RECEIPT_NOT_FOUND"->DirectIssue.MISSING
            status==409->DirectIssue.CONFLICT;else->DirectIssue.UNKNOWN}
        _s.value=DirectUi(busy=false,pending=true,scope=scope,issue=problem)
    }
}
