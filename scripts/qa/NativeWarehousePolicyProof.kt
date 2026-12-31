package com.zylod.wholesale.ui.logistics
import com.zylod.wholesale.data.api.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
fun main(){runBlocking{
    val base=System.getenv("QA_BASE")!!;check(Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base)&&System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1")
    val q=readln();val phase=readln();val old=readln();val w=publicWarehouseApi(base);val client=Retrofit.Builder().baseUrl(base+"/").addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build()
    val policies=client.create(RegistrationPoliciesApi::class.java);val faqs=client.create(PublishedPolicyApi::class.java)
    if(phase=="current"){
        var shelf=FacilityShelf();var pages=0
        do{val cursor=shelf.next;val p=w.page(q,null,cursor,25).body()!!;shelf=shelf.add(p,null,cursor,25)!!;pages++}while(shelf.next!=null)
        check(pages==5&&shelf.total==103&&shelf.rows.size==103&&shelf.rows.map{it.row.id}.toSet().size==103)
        val first=w.page(q,"North",null,25).body()!!;check(first.total==52&&first.allDistrictTotal==103&&first.districts==listOf("North","South"))
        val pick=shelf.rows.last();check(w.page(q,null,pick.from,25).body()!!.data.single{it.id==pick.row.id}==pick.row)
        val empty=w.page(q+"-missing",null,null,25).body()!!;check(empty.success&&empty.data.isEmpty()&&empty.total==0)
        val doc=policies.get("shipping_policy").body()!!.data!!.document!!;check(doc.usable("shipping_policy")&&doc.displayedContent(true)=="প্রকাশিত স্থানীয় নীতির পরীক্ষামূলক পাঠ।")
        val f=faqs.faqs("shipping_policy").body()!!.data;check(f.size==1&&f.single().valid("shipping_policy")&&f.single().answer(true)=="পরীক্ষার প্রকাশিত উত্তর।")
    }else{
        check(w.page(q,"North",old,25).code()==400);val page=w.page(q,"North",null,25).body()!!;check(page.total==51&&page.allDistrictTotal==102&&page.data.none{it.id==old})
        check(policies.get("shipping_policy").code()==404);check(faqs.faqs("shipping_policy").body()!!.data.isEmpty())
    }
    println("Actual native 082/084 Retrofit "+phase+": live public facilities, source-specific policy and FAQ only; no mutations.")
};kotlin.system.exitProcess(0)}
