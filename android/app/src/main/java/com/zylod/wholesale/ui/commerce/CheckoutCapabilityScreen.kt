package com.zylod.wholesale.ui.commerce

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.*

internal enum class CheckoutCapability(val bn:String,val en:String){
    COUPON("কুপন ও প্রোমো কোড","Coupon and promo code"),
    COUPON_DETAIL("কুপনের যোগ্যতা","Coupon eligibility"),
    CREDIT("ক্রেডিট ব্যবহার","Use credit"),
    GIFT("গিফট কার্ড ব্যবহার","Gift card"),
    SPLIT("ভাগ করে পেমেন্ট","Split payment"),
    INSTALLMENT("কিস্তিতে পেমেন্ট","Installment payment"),
}
@Serializable internal data class CouponFundingProgram(val available:Boolean?=null,val code:String?=null,val reason:String?=null)
@Serializable internal data class CouponProgramEnvelope(val success:Boolean=false,val program:CouponFundingProgram?=null)
@Serializable internal data class RecordedCoupon(val id:String,val code:String?=null,val discountType:String?=null,val discountPercent:Double?=null,
    val minOrderAmount:Double?=null,val maxDiscount:Double?=null,val validFrom:String?=null,val validUntil:String?=null,val isActive:Boolean?=null,val redeemable:Boolean?=null)
@Serializable internal data class RecordedCouponEnvelope(val success:Boolean=false,val data:RecordedCoupon?=null,val program:CouponFundingProgram?=null)
@Serializable internal data class WalletCreditRecord(val balance:Double?=null,val currency:String?=null)
internal interface CheckoutCapabilityApi {
    @GET("api/coupons") suspend fun coupons(@Query("limit") limit:Int=1):Response<CouponProgramEnvelope>
    @GET("api/coupons/{id}") suspend fun coupon(@Path("id") id:String):Response<RecordedCouponEnvelope>
    @GET("api/credits/limit") suspend fun creditLimit():Response<JsonObject>
    @GET("api/profile/credits") suspend fun wallet():Response<ApiEnvelope<WalletCreditRecord>>
}
internal enum class CapabilityStatus { LOADING, PAUSED, UNVERIFIED, ERROR, SIGN_IN }
internal fun couponPaused(program:CouponFundingProgram?)=program?.available==false&&program.code=="OFFER_PROGRAM_UNAVAILABLE"
internal fun exactRecordedCoupon(id:String,row:RecordedCoupon?)=row?.takeIf{it.id==id&&it.id.isNotBlank()}
internal fun validWalletCredit(row:WalletCreditRecord?)=row?.takeIf{it.currency=="BDT"&&it.balance?.isFinite()==true}
internal fun creditPaused(code:Int,body:JsonObject?)=code==503&&body?.get("code")?.jsonPrimitive?.contentOrNull=="CREDIT_UNAVAILABLE"
internal data class CheckoutCapabilityState(val status:CapabilityStatus=CapabilityStatus.LOADING,val coupon:RecordedCoupon?=null,
    val wallet:WalletCreditRecord?=null,val walletError:Boolean=false,val recordMissing:Boolean=false)
internal class CheckoutCapabilityViewModel(private val context:Context,private val capability:CheckoutCapability):ViewModel(){
    private val _state=MutableStateFlow(CheckoutCapabilityState());val state=_state.asStateFlow()
    private var generation=0;private var job:Job?=null;private var owner:String?=null
    fun load(id:String){
        job?.cancel();val attempt=++generation
        owner=SessionManager.token()
        _state.value=CheckoutCapabilityState()
        if(capability in setOf(CheckoutCapability.GIFT,CheckoutCapability.SPLIT,CheckoutCapability.INSTALLMENT)){
            _state.value=CheckoutCapabilityState(CapabilityStatus.UNVERIFIED);return
        }
        if(capability==CheckoutCapability.CREDIT&&owner==null){
            _state.value=CheckoutCapabilityState(CapabilityStatus.SIGN_IN);return
        }
        val token=owner
        job=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context).trimEnd('/')
                val builder=OkHttpClient.Builder()
                if(token!=null)builder.addInterceptor{chain->chain.proceed(chain.request().newBuilder().header("Authorization","Bearer "+token).build())}
                val api=Retrofit.Builder().baseUrl(base+"/").client(builder.build()).addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build().create(CheckoutCapabilityApi::class.java)
                when(capability){
                    CheckoutCapability.COUPON,CheckoutCapability.COUPON_DETAIL->{
                        val detail=if(capability==CheckoutCapability.COUPON_DETAIL&&id.isNotBlank())api.coupon(id)else null
                        val row=exactRecordedCoupon(id,detail?.body()?.takeIf{detail.isSuccessful&&it.success}?.data)
                        val programResponse=api.coupons()
                        val program=programResponse.body()?.takeIf{programResponse.isSuccessful&&it.success}?.program
                        val status=when{couponPaused(program)->CapabilityStatus.PAUSED;programResponse.isSuccessful&&program!=null->CapabilityStatus.UNVERIFIED;else->CapabilityStatus.ERROR}
                        if(attempt==generation&&token==SessionManager.token())_state.value=CheckoutCapabilityState(status,coupon=row,recordMissing=detail!=null&&row==null)
                    }
                    CheckoutCapability.CREDIT->{
                        val limit=async{try{val response=api.creditLimit();val error=runCatching{ApiClient.json.decodeFromString<JsonObject>(response.errorBody()?.string().orEmpty())}.getOrNull()
                            when{response.code()==401->CapabilityStatus.SIGN_IN;creditPaused(response.code(),error)->CapabilityStatus.PAUSED;response.isSuccessful->CapabilityStatus.UNVERIFIED;else->CapabilityStatus.ERROR}
                        }catch(e:CancellationException){throw e}catch(_:Exception){CapabilityStatus.ERROR}}
                        val wallet=async{try{val response=api.wallet();validWalletCredit(response.body()?.takeIf{response.isSuccessful&&it.success}?.data)}catch(e:CancellationException){throw e}catch(_:Exception){null}}
                        val status=limit.await();val balance=wallet.await()
                        if(attempt==generation&&token==SessionManager.token())_state.value=CheckoutCapabilityState(status,wallet=balance.takeUnless{status==CapabilityStatus.SIGN_IN},walletError=balance==null)
                    }
                    else->Unit
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==generation)_state.value=CheckoutCapabilityState(CapabilityStatus.ERROR)}
        }
    }
    fun checkOwner(id:String){
        if(capability in setOf(CheckoutCapability.COUPON,CheckoutCapability.COUPON_DETAIL,CheckoutCapability.CREDIT)&&owner!=SessionManager.token())load(id)
    }
    override fun onCleared(){job?.cancel();owner=null;super.onCleared()}
}
@Composable internal fun CheckoutCapabilityScreen(capability:CheckoutCapability,id:String,onBack:(()->Unit)?,openPage:(String,String)->Unit){
    val context=LocalContext.current
    val vm:CheckoutCapabilityViewModel=viewModel(key="checkout-capability-"+capability.name){CheckoutCapabilityViewModel(context.applicationContext,capability)}
    val s by vm.state.collectAsStateWithLifecycle()
    val lang=LocalZylodLanguage.current
    var section by remember(capability,id){mutableStateOf<Int?>(null)}
    LaunchedEffect(capability,id){vm.load(id);while(true){vm.checkOwner(id);delay(500L)}}
    val subOne=when(capability){
        CheckoutCapability.COUPON->zText("কুপনের যোগ্যতা","Coupon eligibility")
        CheckoutCapability.COUPON_DETAIL->zText("কুপনের যোগ্যতা","Coupon eligibility")
        CheckoutCapability.CREDIT->zText("ক্রেডিট যোগ্যতা","Credit eligibility")
        CheckoutCapability.GIFT->zText("গিফট কার্ড যাচাই","Gift card verification")
        CheckoutCapability.SPLIT->zText("ভাগ পেমেন্টের যোগ্যতা","Split eligibility")
        CheckoutCapability.INSTALLMENT->zText("কিস্তির যোগ্যতা","Installment eligibility")
    }
    val subTwo=when(capability){
        CheckoutCapability.COUPON,CheckoutCapability.COUPON_DETAIL->zText("কুপন প্রয়োগ করা যাচ্ছে না","Coupon cannot be applied")
        CheckoutCapability.CREDIT->zText("ক্রেডিটের পর্যালোচনা","Credit review")
        CheckoutCapability.GIFT->zText("গিফট কার্ড অনুপলভ্য","Gift card unavailable")
        CheckoutCapability.SPLIT->zText("ভাগ পেমেন্টের পর্যালোচনা","Split payment review")
        CheckoutCapability.INSTALLMENT->zText("কিস্তির শর্তের পর্যালোচনা","Installment terms review")
    }
    val explanation=when(capability){
        CheckoutCapability.COUPON,CheckoutCapability.COUPON_DETAIL->if(s.status==CapabilityStatus.PAUSED)zText("ডিসকাউন্টের অর্থায়ন ও বিক্রেতার নিষ্পত্তি যাচাই না হওয়া পর্যন্ত কুপন ব্যবহার ও সংগ্রহ বন্ধ। পুরনো ভাউচার সহায়তা পর্যালোচনার জন্য সংরক্ষিত।","Coupon use and collection are paused until funding and seller settlement are verified. Existing vouchers are retained for support review.")else zText("অর্থায়ন ও সার্ভার রিজার্ভেশন যাচাই হয়নি। কুপন প্রয়োগ করা হবে না।","Funding and server reservation are not verified. No coupon will be applied.")
        CheckoutCapability.CREDIT->if(s.status==CapabilityStatus.PAUSED)zText("অনলাইন বাণিজ্যিক ঋণ বর্তমানে অনুপলব্ধ। পুরনো ব্যবস্থার জন্য সহায়তা নিন। ওয়ালেট ব্যালেন্স ঋণের সীমা নয়।","Online trade credit is unavailable. Contact support for an existing arrangement. A wallet balance is not a credit limit.")else zText("ঋণের অনুমোদন ও শোধের শর্ত নিশ্চিত নয়। ক্রেডিট ব্যবহার করা যাবে না।","Credit approval and repayment terms are not confirmed. Credit cannot be applied.")
        CheckoutCapability.GIFT->zText("গিফট কার্ডের অর্থায়ন, নিষ্পত্তি ও একবার ব্যবহারযোগ্য রসিদ যাচাই করা হয়নি। কোনো কোড জমা দেবেন না।","Gift card funding, settlement and unique redemption receipt are not verified. Do not enter a code.")
        CheckoutCapability.SPLIT->zText("এক অর্ডারের চেকআউট একাধিক নতুন পেমেন্ট অংশে ভাগ করার চুক্তি যাচাই করা হয়নি। আগে রেকর্ড করা আংশিক পেমেন্ট আলাদা; অর্ডারের রেকর্ড দেখুন।","Multiple new payment legs in one checkout are not verified. Previously recorded partial payments are separate; use the order record.")
        CheckoutCapability.INSTALLMENT->zText("অনুমোদিত ঋণদাতা, সম্পূর্ণ খরচ ও পরিশোধের শর্ত নিশ্চিত নয়। কিস্তি চালু করা যাবে না।","An approved lender, total cost and repayment terms are not confirmed. Installments cannot be started.")
    }
    if(section!=null)AlertDialog(onDismissRequest={section=null},title={Text(if(section==1)subOne else subTwo)},text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
        Text(explanation)
        Text(zText("কোনো অর্থ কাটা হয়নি, অর্ডার বা ঋণ তৈরি হয়নি।","No funds were deducted; no order or credit was created."))
    }},confirmButton={TextButton({section=null}){Text(zText("ফিরে যান","Back"))}})
    AuthReferenceFrame(title=lang.choose(capability.bn,capability.en),onBack=onBack,onMore={openPage("help-center","")},action=zText("সহায়তা","Help"),onAction={openPage("help-center","")}){
        Surface(shape=RoundedCornerShape(14.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth().testTag("checkout-capability-"+capability.name.lowercase())){
            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(when(s.status){
                    CapabilityStatus.LOADING->zText("যাচাই হচ্ছে…","Checking…")
                    CapabilityStatus.PAUSED->zText("বর্তমানে বন্ধ","Currently paused")
                    CapabilityStatus.SIGN_IN->zText("রেকর্ড দেখতে লগইন করুন","Sign in to view records")
                    CapabilityStatus.ERROR->zText("সার্ভারের অবস্থা যাচাই হয়নি","Could not verify server status")
                    CapabilityStatus.UNVERIFIED->zText("বর্তমানে উপলভ্য নয়","Currently unavailable")
                },fontSize=18.sp,fontWeight=FontWeight.Bold)
                if(s.status==CapabilityStatus.LOADING)LinearProgressIndicator(Modifier.fillMaxWidth())else Text(explanation)
                if(s.status==CapabilityStatus.ERROR)AuthReferenceLink(zText("আবার চেষ্টা","Retry"),{vm.load(id)})
                if(s.status==CapabilityStatus.SIGN_IN)AuthReferenceLink(zText("লগইন করুন","Sign in"),{openPage("login","")})
            }
        }
        if(capability==CheckoutCapability.COUPON_DETAIL){
            if(s.recordMissing)AuthReferenceStatus(zText("কুপনের সঠিক রেকর্ড পাওয়া যায়নি।","The exact voucher could not be loaded."))
            s.coupon?.let{row->
                Text(zText("পুরনো নথিভুক্ত ভাউচার (প্রয়োগযোগ্য নয়)","Recorded voucher (not redeemable)"),fontWeight=FontWeight.Bold)
                row.code?.let{Text(zText("কোড: ","Code: ")+it)}
                row.validUntil?.let{Text(zText("নথিভুক্ত মেয়াদ: ","Recorded expiry: ")+lang.digits(it.take(10)))}
                row.minOrderAmount?.takeIf{it.isFinite()&&it>=0}?.let{Text(zText("নথিভুক্ত ন্যূনতম: ","Recorded minimum: ")+lang.digits("৳"+exactQuantityText(it)))}
            }
        }
        if(capability==CheckoutCapability.CREDIT){
            Text(zText("ওয়ালেটের নথিভুক্ত ব্যালেন্স","Recorded wallet balance"),fontWeight=FontWeight.Bold)
            val amount=s.wallet?.balance
            if(amount!=null)Text(lang.digits("৳"+exactQuantityText(amount)),fontSize=20.sp,fontWeight=FontWeight.Bold)
            else if(s.walletError)Text(zText("ব্যালেন্স লোড হয়নি।","Balance unavailable."))
        }
        if(capability==CheckoutCapability.COUPON)OutlinedTextField("",{},enabled=false,label={Text(zText("প্রোমো কোড (বন্ধ)","Promo code (paused)"))},modifier=Modifier.fillMaxWidth())
        if(capability==CheckoutCapability.COUPON)OutlinedButton({openPage("coupon-detail","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(subOne)}
        else OutlinedButton({section=1},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(subOne)}
        OutlinedButton({section=2},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(subTwo)}
        Button({},enabled=false,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("এখন প্রয়োগ করা যাবে না","Cannot apply now"))}
        when(capability){
            CheckoutCapability.COUPON,CheckoutCapability.COUPON_DETAIL->{AuthReferenceLink(zText("আমার ভাউচার","My vouchers"),{openPage("my-coupons","")});AuthReferenceLink(zText("কুপন","Coupons"),{openPage("coupons","")})}
            CheckoutCapability.CREDIT->AuthReferenceLink(zText("ওয়ালেট দেখুন","View wallet"),{openPage("wallet","")})
            else->Unit
        }
        if(capability==CheckoutCapability.SPLIT)Text(zText("সাধারণ চেকআউটে অর্ডারের জন্য উপযুক্ত একক পেমেন্ট মাধ্যম: ওয়ালেট, ব্যাংক ট্রান্সফার, মোবাইল ব্যাংকিং অথবা প্রযোজ্য হলে ক্যাশ অন ডেলিভারি।","Ordinary checkout uses one eligible method per order: wallet, bank transfer, mobile banking, or COD when eligible."))
        if(capability in setOf(CheckoutCapability.SPLIT,CheckoutCapability.INSTALLMENT,CheckoutCapability.GIFT,CheckoutCapability.CREDIT)){
            AuthReferenceLink(zText("অর্ডারের পেমেন্ট তথ্য","Order payment information"),{openPage("my-orders","")})
        }
        AuthReferenceLink(zText("পেমেন্টের শর্ত","Payment terms"),{openPage("payment-terms","")})
    }
}
