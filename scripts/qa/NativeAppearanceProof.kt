package com.zylod.wholesale.ui.account
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 fun c(t:String)=reviewedOwnerWire(base,t){true}.create(AppearanceApi::class.java)
 val a=c(readln());val b=c(readln());val guest=c("unrecorded-fixture");val l=AppearanceKind.LANGUAGE;val t=AppearanceKind.THEME
 check(guest.language().code()==401&&guest.theme().code()==401);check(a.readChoice(l)==AccountAppearance("bn",false)&&a.readChoice(t)==AccountAppearance("system",false))
 check(t.deviceValue(null)=="light");check(a.writeChoice(l,"en")==AccountAppearance("en",true));check(a.readChoice(t)==AccountAppearance("system",true))
 // The shared settings-row flag is deliberately NOT called an explicit theme selection.
 check(a.writeChoice(t,"dark")==AccountAppearance("dark",true)&&a.readChoice(l)?.value=="en");check(b.readChoice(l)==AccountAppearance("bn",false)&&b.readChoice(t)==AccountAppearance("system",false));check(a.writeChoice(t,"system")!=null&&a.writeChoice(l,"bn")!=null)
 println("Real native account appearance: no record on default reads; language and theme save independently; an unrelated account is unchanged. The server default system does not replace fresh-device light.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
