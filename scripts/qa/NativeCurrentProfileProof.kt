package com.zylod.wholesale.ui.profile
import com.zylod.wholesale.data.api.reviewedOwnerHttp
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!
 check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 fun client(token:String)=Retrofit.Builder().baseUrl(base+"/").client(reviewedOwnerHttp(token){true}).addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(CurrentProfileApi::class.java)
 val a=client(readln());val second=client(readln());val b=client(readln());val other=client(readln());val guest=client("fixture-unknown-session")
 check(guest.profile().code()==401&&guest.session().code()==401)
 val p=a.profile().body()!!.data;check(p.valid()&&p.id=="qa-buyer"&&p.displayName()=="পরীক্ষার ক্রেতা"&&p.buyerProfile?.businessName=="পরীক্ষার দোকান"&&p.quickPages().contains("buyer-orders")&&p.emailVerified()&&!p.phoneVerified());check(p.profileCompletionPct==60)
 val seller=b.profile().body()!!.data;check(seller.valid()&&seller.id=="qa-seller"&&seller.displayName()=="পরীক্ষার সরবরাহকারী"&&!seller.quickPages().contains("buyer-orders"))
 check(other.profile().body()!!.data.displayName()==null)
 check(a.session().body()!!.data.expiresAt!=null);check(second.profile().body()!!.data.id==p.id)
 check(a.logout().let{it.isSuccessful&&it.body()?.success==true});check(a.profile().code()==401&&a.session().code()==401)
 check(second.session().isSuccessful&&second.profile().body()!!.data==p&&b.profile().body()!!.data==seller)
 println("Actual native 088/091: buyer and supplier names, recorded contact status, role shortcuts, no invented email-local name; only the specifically reviewed session closed. Independent sessions stayed valid.")
};kotlin.system.exitProcess(0)}
