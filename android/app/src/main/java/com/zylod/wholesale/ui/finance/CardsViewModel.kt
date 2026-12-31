package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

internal enum class ReferenceIssue { Login, Read, Permission, Limit, Changed, Unconfirmed }
internal data class CardArchive(
    val rows: List<CardDto> = emptyList(), val busy: Boolean = true,
    val enrollmentDisabled: Boolean? = null, val issue: ReferenceIssue? = null
)

/** A reference is not a payment credential. Resolve against the exact signed-in server;
 * do not persist financial records, reuse another account's cache, or infer a card network. */
internal class CardsViewModel(private val ctx: Context) : ViewModel() {
    private val _state = MutableStateFlow(CardArchive())
    val state = _state.asStateFlow()
    private var sequence = 0
    private var job: Job? = null
    private var token: String? = null
    private var wire: FinanceApi? = null

    fun isCurrent() = token != null && SessionManager.token() == token
    private fun current(g: Int) = g == sequence && isCurrent()

    private suspend fun read(api: FinanceApi): CardArchive {
        val response = api.cards()
        val problem = when (response.code()) {
            401 -> ReferenceIssue.Login
            403 -> ReferenceIssue.Permission
            429 -> ReferenceIssue.Limit
            else -> if (!response.isSuccessful) ReferenceIssue.Read else null
        }
        if (problem != null) return CardArchive(busy = false, issue = problem)
        val payload = response.body()?.takeIf { it.success } ?: error("missing archive")
        val rows = payload.data ?: error("missing records")
        check(rows.all { !it.id.isNullOrBlank() } && rows.distinctBy { it.id }.size == rows.size)
        return CardArchive(rows.map { it.copy(last4 = cardSuffix(it.last4), holderName = null, brand = it.brand?.takeIf { label -> label.length in 1..40 && label.all { c -> c.isLetter() || c in " -." } }) }, false,
            enrollmentDisabled = payload.enrollment?.available?.not())
    }

    fun load() {
        val g = ++sequence
        job?.cancel()
        val t = SessionManager.token()
        token = t
        wire = null
        _state.value = if (t == null) CardArchive(busy = false, issue = ReferenceIssue.Login) else CardArchive()
        if (t == null) return
        job = viewModelScope.launch {
            try {
                val api = pinnedPaymentWire(ServerConfig.resolve(ctx), t).create(FinanceApi::class.java)
                val archive = read(api)
                if (current(g)) { wire = api; _state.value = archive }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { if (current(g)) _state.value = CardArchive(busy = false, issue = ReferenceIssue.Read) }
        }
    }

    /** Compare with the reviewed record before removing. After an ambiguous response,
     * only read again; never resend a removal to resolve a lost acknowledgement. */
    fun remove(reviewed: CardDto) {
        val api = wire ?: return
        val g = sequence
        val original = _state.value
        val id = reviewed.id ?: return
        if (!current(g) || original.busy || original.issue != null || reviewed !in original.rows) return
        _state.value = original.copy(busy = true)
        job = viewModelScope.launch {
            var latest = original
            val result = removeReviewedReference(reviewed, { current(g) }, {
                latest = read(api)
                check(latest.issue == null)
                latest.rows.singleOrNull { it.id == id }
            }) { api.deleteCard(id); Unit }
            if (!current(g)) return@launch
            _state.value = when (result) {
                RemovalResult.NoLongerListed -> latest
                RemovalResult.Changed -> latest.copy(issue = ReferenceIssue.Changed)
                RemovalResult.ReadFailed -> CardArchive(busy = false, issue = latest.issue ?: ReferenceIssue.Read)
                RemovalResult.Unconfirmed -> CardArchive(busy = false, issue = latest.issue?.takeUnless { it == ReferenceIssue.Read } ?: ReferenceIssue.Unconfirmed)
                RemovalResult.SessionChanged -> CardArchive(busy = false, issue = ReferenceIssue.Login)
            }
        }
    }
}
