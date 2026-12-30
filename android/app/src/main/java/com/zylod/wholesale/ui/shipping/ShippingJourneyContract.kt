package com.zylod.wholesale.ui.shipping

import com.zylod.wholesale.data.api.AddressDto
import com.zylod.wholesale.data.api.FreightRateRecord
import com.zylod.wholesale.data.api.CheckoutQuoteOption
import com.zylod.wholesale.ui.checkout.parseCheckoutSelection
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.UUID

internal data class ShippingRoute(val ids:List<String>?=null,val addressId:String?=null,val handoff:String?=null,val invalid:Boolean=false){
    fun query():String=buildList{
        ids?.let{add("cartItemIds="+enc(it.joinToString(",")))}
        addressId?.let{add("addressId="+enc(it))}
        handoff?.let{add("shippingReview="+enc(it))}
    }.joinToString("&")
    companion object{
        private fun enc(s:String)=URLEncoder.encode(s,"UTF-8")
        fun parse(raw:String):ShippingRoute{
            val cart=parseCheckoutSelection(raw)
            if(cart.error!=null || cart.recoverOnly)return ShippingRoute(invalid=true)
            val fields=raw.removePrefix("?").split('&')
            fun field(name:String):String?{
                val values=fields.filter{it.substringBefore('=')==name}
                if(values.isEmpty())return null
                require(values.size==1 && values[0].contains('='))
                val v=URLDecoder.decode(values.single().substringAfter('='),"UTF-8")
                require(v.length in 1..200 && v.none{it.isWhitespace()||it.isISOControl()||it in "/?#&"});return v
            }
            return try{
                val id=field("addressId");val review=field("shippingReview")
                require(review==null || id!=null && UUID.fromString(review).toString()==review)
                ShippingRoute(cart.ids,id,review)
            }catch(_:IllegalArgumentException){ShippingRoute(invalid=true)}
        }
    }
}
internal fun checkedAddressBook(who:String,rows:List<AddressDto>?):List<AddressDto>?{
    if(who.isBlank()||rows==null||rows.map{it.id}.distinct().size!=rows.size||
        rows.any{it.id.isNullOrBlank() || it.userId!=who} || rows.count{it.isDefault}>1)return null
    return rows
}
internal data class ReviewedFreight(val supplier:String,val method:String,val rate:String,val price:Double)
internal data class ShippingReview(val base:String,val owner:String,val address:AddressDto,val ids:List<String>?,
    val fingerprint:String?=null,val chosen:List<ReviewedFreight> = emptyList())
/** The navigation URI contains only opaque IDs. Full addresses and quotations stay inside this account's memory. */
internal object ShippingHandoffs{
    private val entries=linkedMapOf<String,Pair<Long,ShippingReview>>()
    @Synchronized fun put(value:ShippingReview):String{
        val now=System.nanoTime();entries.entries.removeAll{now-it.value.first>30L*60*1_000_000_000}
        while(entries.size>=24)entries.remove(entries.keys.first())
        val k=UUID.randomUUID().toString();entries[k]=now to value;return k
    }
    @Synchronized fun get(k:String?,base:String,owner:String,route:ShippingRoute):ShippingReview?{
        val entry=entries[k]?:return null
        if(System.nanoTime()-entry.first>30L*60*1_000_000_000){entries.remove(k);return null}
        return entry.second.takeIf{it.base==base&&it.owner==owner&&it.address.id==route.addressId&&it.ids==route.ids}
    }
}
internal fun acceptedShipmentRate(group:String,record:FreightRateRecord):ReviewedFreight?{
    val rate=record.rateId?.takeIf(String::isNotBlank)?:return null
    val method=record.methodId?.takeIf(String::isNotBlank)?:return null
    val fee=record.price?.takeIf{it.isFinite()&&it>=0}?:return null
    return ReviewedFreight(group,method,rate,fee).takeIf{group.isNotBlank()}
}
internal fun restoredShippingMethod(review:ShippingReview?,address:AddressDto?,fingerprint:String,supplier:String,options:List<CheckoutQuoteOption>):String?{
    if(review==null||review.address!=address||review.fingerprint!=fingerprint)return null
    val old=review.chosen.singleOrNull{it.supplier==supplier}?:return null
    return options.singleOrNull{it.rateId==old.rate && it.methodId==old.method && it.price==old.price}?.methodId
}
internal data class ResolvedAddress(val id:String,val changed:Boolean=false)
internal fun resolveCheckoutAddress(rows:List<AddressDto>,old:AddressDto?,previousId:String,requestedId:String?,snapshot:AddressDto?):ResolvedAddress{
    val id=previousId.takeIf(String::isNotBlank) ?: requestedId
    if(id!=null){
        val current=rows.singleOrNull{it.id==id}?:return ResolvedAddress("",true)
        if(old!=null&&old!=current || old==null&&snapshot!=null&&snapshot!=current)return ResolvedAddress("",true)
        return ResolvedAddress(id)
    }
    val preferred=rows.singleOrNull{it.isDefault}?:rows.singleOrNull()
    return ResolvedAddress(preferred?.id.orEmpty())
}
