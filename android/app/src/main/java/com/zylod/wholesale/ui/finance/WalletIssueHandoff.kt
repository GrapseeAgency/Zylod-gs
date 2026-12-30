package com.zylod.wholesale.ui.finance

import java.util.UUID

/** Only an opaque key visits the saved navigation route. A lost process,
 * changed account/origin, replaced/expired draft or missing capability must
 * never reconstruct the financial reference or a private support narrative. */
internal object WalletIssueHandoff{
    internal class Draft(val key:String,val id:String,val description:String,private val token:String,private val origin:String,private val until:Long){
        fun matches(key:String,token:String?,origin:String?,now:Long):Boolean=this.key==key && token==this.token && origin==this.origin && now<=until
    }
    @Volatile private var value:Draft?=null
    @Synchronized fun prepare(id:String,description:String,token:String?,origin:String?,now:Long=System.currentTimeMillis()):String?{
        if(id.isBlank() || description.trim().length !in 20..2000 || token.isNullOrBlank() || origin.isNullOrBlank())return null
        val key=UUID.randomUUID().toString();value=Draft(key,id,description.trim(),token,origin,now+5*60*1000);return key
    }
    fun resolve(key:String,token:String?,origin:String?,now:Long=System.currentTimeMillis())=value?.takeIf{it.matches(key,token,origin,now)}
    @Synchronized fun clear(key:String){if(value?.key==key)value=null}
}
