package com.zylod.wholesale.ui.reviews

import com.zylod.wholesale.data.api.*
import java.net.URI
import java.net.URLDecoder

internal fun selectedReviewProduct(raw:String?):String?{
    val source=raw?.removePrefix("?")?.trim()?.takeIf(String::isNotBlank)?:return null
    fun key(s:String):String?=try{URLDecoder.decode(s,"UTF-8").trim().takeIf{it.isNotEmpty()&&it.length<=512&&!it.any(Char::isISOControl)&&!it.contains('/')}}
        catch(_:IllegalArgumentException){null}
    if('=' !in source && '&' !in source)return key(source)
    return source.split('&').filter{it.substringBefore('=') in setOf("productId","id","slug")}.map{key(it.substringAfter('=',""))?:return null}.distinct().singleOrNull()
}
internal fun verifiedReviewProduct(key:String,p:ReviewedProduct?):ReviewedProduct?=p?.takeIf {
    !it.id.isNullOrBlank() && !it.name.isNullOrBlank() && (it.id==key || it.slug==key)
}
internal data class ReviewChoices(val stars:Int?=null,val verified:Boolean=false,val media:Boolean=false,val sort:String="newest"){
    fun params(cursor:String?):Map<String,String>{
        require(stars==null || stars in 1..5);require(sort in setOf("newest","highest","lowest"))
        return buildMap{put("limit","12");put("sortBy",sort);stars?.let{put("rating",it.toString())};if(verified)put("verified","true");if(media)put("withMedia","true");cursor?.let{put("cursor",it)}}
    }
}
internal data class ReviewArchivePage(val roots:List<NativeReviewRoot>,val summary:NativeReviewSummary,val matchCount:Int,val next:String?)
internal fun reviewArchivePage(r:NativeReviewResponse?,choice:ReviewChoices):ReviewArchivePage? {
    if(r?.success!=true)return null
    val rows=r.data?.reviews ?:return null;val summary=r.data.summary?:return null;val meta=r.pagination?:return null
    val count=summary.totalReviews?:return null;val avg=summary.avgRating?:return null
    val matched=meta.total?:return null;val more=meta.hasMore?:return null;val next=meta.nextCursor?.takeIf(String::isNotBlank)
    if(count<0||matched !in 0..count||!avg.isFinite()||avg !in 0.0..5.0||meta.limit!=12||rows.size>12||rows.size>matched||more!=(next!=null)||more&&rows.isEmpty())return null
    if(rows.distinctBy{it.id}.size!=rows.size || rows.any{it.id.isNullOrBlank() || it.replyToId!=null || it.rating !in 1..5 ||
        (choice.stars!=null && it.rating!=choice.stars) || (choice.verified && it.verifiedPurchase!=true) ||
        (choice.media && it.images.none(String::isNotBlank)) || it.replies.distinctBy{reply->reply.id}.size!=it.replies.size ||
        it.replies.any{reply->reply.id.isNullOrBlank() || reply.replyToId!=it.id}})return null
    // Keep reply bodies as replies. They never become ratings or independently "verified" reviews.
    return ReviewArchivePage(rows,summary,matched,next)
}
internal fun storedReviewImage(origin:String,raw:String):String?=try{
    val ref=URI(raw.trim());val base=URI(origin)
    val joined=base.resolve(ref)
    val clean=joined.rawPath
    if(base.scheme !in setOf("http","https") || base.host==null || joined.scheme!=base.scheme ||
        !joined.host.equals(base.host,ignoreCase=true) || joined.port!=base.port || joined.rawUserInfo!=null || joined.query!=null || joined.fragment!=null ||
        !clean.startsWith("/uploads/review-media/") || clean.removePrefix("/uploads/review-media/").let{!it.matches(Regex("[A-Za-z0-9][A-Za-z0-9_.-]{0,200}"))||it.contains("..")})null else joined.toString()
}catch(_:Exception){null}
