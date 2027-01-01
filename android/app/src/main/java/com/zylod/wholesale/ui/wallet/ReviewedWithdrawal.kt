package com.zylod.wholesale.ui.wallet

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.math.BigDecimal
import java.util.UUID

internal val withdrawalMethods = listOf("bank", "bKash", "Nagad", "Rocket", "Upay")
internal val withdrawalStatuses = listOf("all", "pending", "processing", "completed", "failed")
internal fun railPath(rail: String): String = when (rail) {
    "buyer" -> "api/buyer/withdrawals"
    "supplier" -> "api/wallet/withdraw"
    else -> error("Unknown withdrawal rail")
}
private val snapshotPattern = Regex("[a-f0-9]{64}")

@Serializable internal data class WithdrawalBasis(
    val ownerId: String, val rail: String, val source: String, val snapshot: String?, val state: String,
    val currency: String?, val recordedBalance: Double?, val balance: Double?, val onHold: Double?,
    val available: Double?, val buyerHeld: Double?, val supplierHeld: Double?, val minimumBdt: Int,
    val holdCreated: Boolean, val transferInitiated: Boolean, val destinationVerified: Boolean,
) {
    fun valid(owner: String, role: String): Boolean {
        if (owner.isBlank() || owner != ownerId || rail != role || rail !in setOf("buyer", "supplier") ||
            source != "current_withdrawal_review" || minimumBdt != 50 || holdCreated || transferInitiated || destinationVerified) return false
        if (state != "recorded") return snapshot == null && available == null && balance == null && when (state) {
            "not_opened" -> currency == null && recordedBalance == null
            "incompatible" -> currency != null && currency != "BDT"
            "unavailable" -> currency == "BDT"
            else -> false
        }
        val gross = walletMinor(balance) ?: return false
        val buyer = walletMinor(buyerHeld) ?: return false
        val supplier = walletMinor(supplierHeld) ?: return false
        val held = walletMinor(onHold) ?: return false
        return snapshot != null && snapshotPattern.matches(snapshot) && currency == "BDT" &&
            walletMinor(recordedBalance) == gross && gross >= 0 && buyer >= 0 && supplier >= 0 &&
            held == buyer + supplier && walletMinor(available) == (gross - held).coerceAtLeast(0)
    }
    fun amount(raw: String): Long? = tradeAmount(raw)?.movePointRight(2)?.longValueExact()?.takeIf {
        valid(ownerId, rail) && state == "recorded" && it in 5000L..(walletMinor(available) ?: -1L)
    }
}

/** Transient only. No account number, beneficiary, or bank name is saved in navigation, disk or the receipt key. */
internal class WithdrawalDestination private constructor(val method: String, private val fields: JsonObject, val suffix: String) {
    fun body(poisha: Long) = buildJsonObject {
        put("amount", BigDecimal.valueOf(poisha, 2).toPlainString()); fields.forEach { (k, v) -> put(k, v) }
    }
    fun marker(key: String, create: Boolean, mark: (String,String,Boolean)->String?) = mark(key, fields.toString(), create)
    companion object {
        fun from(method: String, account: String, holder: String, bank: String): WithdrawalDestination? {
            val number = account.trim().map { if (it in '০'..'৯') '0' + (it-'০') else it }.joinToString("")
            val name = holder.trim(); val institution = if (method == "bank") bank.trim() else ""
            if (method !in withdrawalMethods || number.length !in 6..40 || name.length !in 2..80 ||
                institution.length > 80 || listOf(number,name,institution).any { it.any(Char::isISOControl) }) return null
            val fields = buildJsonObject {
                put("method", method); put("accountNumber", number); put("holderName", name)
                if (institution.isNotEmpty()) put("bankName", institution)
            }
            return WithdrawalDestination(method, fields, number.takeLast(4))
        }
    }
}

@Serializable internal data class FrozenWithdrawal(val owner: String, val rail: String, val key: String,
    val basis: String, val poisha: Long, val available: Long, val held: Long, val method: String,
    val suffix: String, val marker: String) {
    fun valid() = owner.isNotBlank() && rail in setOf("buyer","supplier") && Regex("[A-Za-z0-9_-]{16,100}").matches(key) &&
        snapshotPattern.matches(basis) && poisha in 5000L..available && available <= 9007199254740991L &&
        held in 0L..(9007199254740991L - poisha) && method in withdrawalMethods && suffix.length == 4 && snapshotPattern.matches(marker)
    fun reviewed(d: WithdrawalDestination, mark: (String,String,Boolean)->String?) =
        if (valid() && d.method == method && d.suffix == suffix && d.marker(key,false,mark) == marker) d.body(poisha) else null
    companion object {
        fun freeze(v: WithdrawalBasis, raw: String, d: WithdrawalDestination, mark: (String,String,Boolean)->String?): FrozenWithdrawal? {
            val amount = v.amount(raw) ?: return null; val key = UUID.randomUUID().toString()
            return FrozenWithdrawal(v.ownerId,v.rail,key,v.snapshot ?: return null,amount,walletMinor(v.available) ?: return null,
                walletMinor(v.onHold) ?: return null,d.method,d.suffix,d.marker(key,true,mark) ?: return null).takeIf { it.valid() }
        }
    }
}
@Serializable internal data class WithdrawalOriginal(val payoutId: String, val amount: Double, val status: String, val onHoldAfter: Double, val availableAfter: Double) {
    fun matches(f: FrozenWithdrawal) = f.valid() && payoutId.isNotBlank() && status == "pending" && walletMinor(amount) == f.poisha &&
        walletMinor(onHoldAfter) == f.held + f.poisha && walletMinor(availableAfter) == f.available - f.poisha
}
@Serializable internal data class WithdrawalRow(val id:String,val amount:Double,val currency:String,val method:String,val status:String,
    val reference:String?,val submittedAt:String,val processedAt:String?) {
    fun valid()=id.isNotBlank() && (walletMinor(amount) ?: -1)>0 && currency=="BDT" && status.isNotBlank() && method.isNotBlank() && submittedAt.isNotBlank()
}
@Serializable internal data class WithdrawalArchive(val rail:String,val source:String,val status:String,val counts:Map<String,Int>,
    val matching:Int,val items:List<WithdrawalRow>,val nextCursor:String?) {
    fun valid(role:String,filter:String)=rail==role && source=="withdrawal_filings" && status==filter && status in withdrawalStatuses &&
        counts.values.all { it>=0 } && matching==counts[filter] && items.size<=20 && items.all { it.valid() && (filter=="all" || it.status==filter) } &&
        items.map { it.id }.distinct().size==items.size && (nextCursor==null || nextCursor.isNotBlank() && items.isNotEmpty())
}
@Serializable internal data class WithdrawalCurrent(val id:String,val amount:Double,val currency:String,val method:String,val status:String,
    val reference:String?,val createdAt:String,val processedAt:String?)
@Serializable internal data class WithdrawalAttestation(val amount:Double,val currency:String,val method:String,val reference:String,
    val settledAt:String,val recordedAt:String,val basis:String)
@Serializable internal data class WithdrawalDetail(val rail:String,val source:String,val filing:WithdrawalCurrent,val transferEvidence:WithdrawalAttestation?) {
    fun valid(role:String,id:String):Boolean {
        val p=filing; val e=transferEvidence
        return rail==role && source=="withdrawal_filing" && p.id==id && id.isNotBlank() && p.currency=="BDT" &&
            (walletMinor(p.amount) ?: -1)>0 && p.method.isNotBlank() && p.status.isNotBlank() && p.createdAt.isNotBlank() &&
            (e==null || p.status=="completed" && e.basis=="operator_attested" && e.amount==p.amount && e.method==p.method &&
                e.currency==p.currency && e.reference.isNotBlank() && e.reference==p.reference && e.settledAt.isNotBlank() && e.recordedAt.isNotBlank())
    }
}
internal interface WithdrawalApi {
    @GET suspend fun preflight(@Url url:String):Response<OwnerReply<WithdrawalBasis>>
    @GET suspend fun original(@Url url:String,@Header("Idempotency-Key") key:String):Response<OwnerReply<WithdrawalOriginal>>
    @POST suspend fun file(@Url url:String,@Header("Idempotency-Key") key:String,@Header("X-Zylod-Reviewed-Owner") owner:String,
        @Header("X-Zylod-Reviewed-Funds") basis:String,@Body reviewed:JsonObject):Response<OwnerReply<WithdrawalOriginal>>
    @GET("api/wallet/withdrawal-filings") suspend fun archive(@Query("rail") rail:String,@Query("status") filter:String,
        @Query("cursor") cursor:String?=null,@Query("limit") limit:Int=20):Response<OwnerReply<WithdrawalArchive>>
    @GET("api/wallet/withdrawal-filings/{id}") suspend fun detail(@Path("id") id:String,@Query("rail") rail:String):Response<OwnerReply<WithdrawalDetail>>
}
