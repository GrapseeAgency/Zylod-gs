package com.zylod.wholesale.ui.auth

import android.content.Context
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.data.session.ProfileHydrator
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit

/** The native 006/007 routes verify only the signed-in account's current
 * registered contact. Neither the route query nor the UI supplies a new
 * contact value. Server-supported replacement is a separate capability. */
private enum class ContactState { LOADING, READY, NO_SESSION, MISSING, FAILURE, CONFIRMED }
private enum class ContactError { LOAD, DELIVERY, EXPIRED_OR_WRONG, RATE_LIMIT, UNKNOWN, CHANGED }
private data class ContactUiState(
    val phase: ContactState = ContactState.LOADING,
    val target: String? = null,
    val sending: Boolean = false,
    val checking: Boolean = false,
    val expiresElapsed: Long = 0,
    val resendElapsed: Long = 0,
    val verifyAfterElapsed: Long = 0,
    val now: Long = SystemClock.elapsedRealtime(),
    val error: ContactError? = null,
    val fixture: Boolean = false,
)
private data class ContactScope(
    val origin: String, val session: String, val id: String, val target: String,
    val profileApi: ProfileApi, val authApi: AuthApi,
)

private class ContactVerificationViewModel(private val context: Context, private val channel: VerificationChannel) : ViewModel() {
    private val _state = MutableStateFlow(ContactUiState())
    val state: StateFlow<ContactUiState> = _state
    private var scope: ContactScope? = null

    fun tick() {
        val current = scope
        if (current != null && SessionManager.token() != current.session) {
            scope = null
            _state.value = ContactUiState(phase = ContactState.NO_SESSION)
        } else _state.update { it.copy(now = SystemClock.elapsedRealtime()) }
    }
    fun load() {
        if (_state.value.sending || _state.value.checking) return
        scope = null
        _state.value = ContactUiState()
        val token = SessionManager.token()
        if (token == null) {
            _state.value = ContactUiState(phase = ContactState.NO_SESSION)
            return
        }
        viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(context).trimEnd('/')
                // Freeze the per-operation account; do not allow the shared
                // dynamic bearer interceptor to attach an unrelated later login.
                val client = OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS)
                    .addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("Authorization", "Bearer " + token).build()) }
                    .build()
                val retrofit = Retrofit.Builder().baseUrl(base + "/").client(client)
                    .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
                val profileApi = retrofit.create(ProfileApi::class.java)
                val authApi = retrofit.create(AuthApi::class.java)
                val response = profileApi.me()
                if (SessionManager.token() != token || response.code() == 401 || response.code() == 403) {
                    _state.value = ContactUiState(phase = ContactState.NO_SESSION); return@launch
                }
                val profile = response.body()?.takeIf { response.isSuccessful && it.success }?.data
                if (profile == null || profile.id.isBlank()) {
                    _state.value = ContactUiState(phase = ContactState.FAILURE, error = ContactError.LOAD); return@launch
                }
                val target = channel.target(profile)
                if (target == null || normalizedBuyerContact(target, channel == VerificationChannel.PHONE) != target) {
                    _state.value = ContactUiState(phase = ContactState.MISSING); return@launch
                }
                scope = ContactScope(base, token, profile.id, target, profileApi, authApi)
                _state.value = ContactUiState(phase = if (channel.confirmed(profile)) ContactState.CONFIRMED else ContactState.READY, target = target)
                cacheConfirmedProfile(profile, token)
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                _state.value = ContactUiState(phase = ContactState.FAILURE, error = ContactError.LOAD)
            }
        }
    }

    private fun active(held: ContactScope): Boolean = scope === held && SessionManager.token() == held.session
    private fun invalidated() { scope = null; _state.value = ContactUiState(phase = ContactState.NO_SESSION) }
    private fun cacheConfirmedProfile(profile: ProfileMeDto, token: String) {
        if (SessionManager.token() != token) return
        val cached = ProfileHydrator.currentProfile()
        val fresh = profile.toUserProfileSeed()
        val merged = cached?.takeIf { it.id == profile.id }?.copy(
            phone = fresh.phone, email = fresh.email, isPhoneVerified = fresh.isPhoneVerified, isEmailVerified = fresh.isEmailVerified,
        ) ?: fresh
        if (SessionManager.token() == token) ProfileHydrator.setUser(merged)
    }
    fun send() {
        val held = scope ?: return
        val state = _state.value
        if (!active(held)) { invalidated(); return }
        if (state.phase != ContactState.READY || state.sending || state.checking ||
            SystemClock.elapsedRealtime() < state.resendElapsed) return
        _state.update { it.copy(sending = true, error = null) }
        viewModelScope.launch {
            try {
                val response = held.authApi.otpSend(OtpSendRequest(held.target, channel.purpose))
                if (!active(held) || response.code() == 401 || response.code() == 403) {
                    invalidated(); return@launch
                }
                if (!response.isSuccessful) {
                    val wait = response.headers()["Retry-After"]?.toLongOrNull()?.coerceIn(1L, 3600L)
                    _state.update { it.copy(sending = false,
                        resendElapsed = wait?.let { retry -> SystemClock.elapsedRealtime() + retry * 1000L } ?: it.resendElapsed,
                        error = if (response.code() == 429) ContactError.RATE_LIMIT else ContactError.DELIVERY) }
                    return@launch
                }
                val body = response.body()
                val duration = challengeDuration(body, response.headers().getDate("Date")?.time ?: System.currentTimeMillis())
                val now = SystemClock.elapsedRealtime()
                _state.update { it.copy(sending = false, now = now, expiresElapsed = duration?.let { millis -> now + millis } ?: 0L,
                    resendElapsed = now + 60_000L, fixture = !body?.otpCode.isNullOrBlank() || !body?.devCode.isNullOrBlank(),
                    error = if (duration == null) ContactError.UNKNOWN else null) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (!active(held)) { invalidated(); return@launch }
                _state.update { it.copy(sending = false, expiresElapsed = 0L,
                    resendElapsed = SystemClock.elapsedRealtime() + 60_000L, error = ContactError.UNKNOWN) }
            }
        }
    }
    fun verify(code: String) {
        val held = scope ?: return
        val state = _state.value
        if (!active(held)) { invalidated(); return }
        if (state.phase != ContactState.READY || state.sending || state.checking ||
            SystemClock.elapsedRealtime() >= state.expiresElapsed || SystemClock.elapsedRealtime() < state.verifyAfterElapsed || !Regex("[0-9]{6}").matches(code)) return
        _state.update { it.copy(checking = true, error = null) }
        viewModelScope.launch {
            try {
                val response = held.authApi.otpVerify(OtpVerifyRequest(held.target, code, channel.purpose))
                if (!active(held) || response.code() == 403) { invalidated(); return@launch }
                if (!response.isSuccessful) {
                    val retry = response.headers()["Retry-After"]?.toLongOrNull()?.coerceIn(1L, 3600L)
                    _state.update { it.copy(checking = false,
                        verifyAfterElapsed = retry?.let { delay -> SystemClock.elapsedRealtime() + delay * 1000L } ?: it.verifyAfterElapsed,
                        error = when (response.code()) {
                        401 -> ContactError.EXPIRED_OR_WRONG
                        429 -> ContactError.RATE_LIMIT
                        else -> ContactError.UNKNOWN
                    }) }; return@launch
                }
                if (response.body()?.let { it.success && it.verified } != true) {
                    _state.update { it.copy(checking = false, expiresElapsed = 0L, error = ContactError.UNKNOWN) }; return@launch
                }
                // A verified code does not by itself prove account state.
                // Read the authoritative flag, identity and unchanged contact.
                val profile = held.profileApi.me().let { result ->
                    result.body()?.takeIf { result.isSuccessful && it.success }?.data
                }
                if (!active(held)) { invalidated(); return@launch }
                if (profile == null) {
                    _state.update { it.copy(checking = false, expiresElapsed = 0L, error = ContactError.UNKNOWN) }; return@launch
                }
                if (!channel.matches(profile, held.id, held.target)) {
                    scope = null
                    _state.value = ContactUiState(phase = ContactState.FAILURE, error = ContactError.CHANGED); return@launch
                }
                cacheConfirmedProfile(profile, held.session)
                _state.update { it.copy(checking = false, expiresElapsed = 0L,
                    phase = if (channel.confirmed(profile)) ContactState.CONFIRMED else ContactState.READY,
                    error = if (channel.confirmed(profile)) null else ContactError.UNKNOWN) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (!active(held)) { invalidated(); return@launch }
                _state.update { it.copy(checking = false, expiresElapsed = 0L, error = ContactError.UNKNOWN) }
            }
        }
    }
}
private class ContactVmFactory(private val context: Context, private val channel: VerificationChannel) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = ContactVerificationViewModel(context, channel) as T
}
@Composable
internal fun ContactVerificationScreen(
    channel: VerificationChannel,
    onBack: (() -> Unit)?,
    openPage: (String, String) -> Unit,
) {
    val context = LocalContext.current
    val vm: ContactVerificationViewModel = viewModel(key = "verified-contact-" + channel.name, factory = ContactVmFactory(context.applicationContext, channel))
    val state by vm.state.collectAsStateWithLifecycle()
    val english = LocalZylodLanguage.current.code == "en"
    val phone = channel == VerificationChannel.PHONE
    var code by remember { mutableStateOf("") }
    val fresh = state.expiresElapsed > state.now
    val busy = state.sending || state.checking
    val seconds = ((state.resendElapsed - state.now).coerceAtLeast(0L) + 999L) / 1000L
    val back = { if (!busy) onBack?.invoke() ?: Unit }
    BackHandler(onBack = back)
    LaunchedEffect(Unit) { vm.load(); while (true) { vm.tick(); delay(1000) } }
    LaunchedEffect(state.expiresElapsed) { code = "" }
    val title = if (phone) zText("ফোন যাচাই", "Verify phone") else zText("ইমেইল যাচাই", "Verify email")
    val confirmed = state.phase == ContactState.CONFIRMED
    AuthReferenceFrame(
        title = "", onBack = back, onMore = { openPage("help-center", "") },
        action = when (state.phase) {
            ContactState.NO_SESSION -> zText("লগইন করুন", "Log in")
            ContactState.FAILURE -> zText("আবার চেষ্টা করুন", "Retry")
            ContactState.CONFIRMED, ContactState.MISSING -> zText("ফিরে যান", "Go back")
            else -> zText("নিশ্চিত করুন", "Confirm")
        },
        enabled = state.phase !in listOf(ContactState.LOADING, ContactState.READY) || fresh && state.now >= state.verifyAfterElapsed && code.length == 6,
        busy = busy,
        onAction = {
            when (state.phase) {
                ContactState.NO_SESSION -> openPage("login", "")
                ContactState.FAILURE -> vm.load()
                ContactState.CONFIRMED, ContactState.MISSING -> back()
                ContactState.READY -> vm.verify(code)
                ContactState.LOADING -> Unit
            }
        },
    ) {
        AuthReferenceHead(title, if (phone) zText("মোবাইল নম্বর নিশ্চিত করুন", "Confirm your mobile number")
            else zText("ইমেইলে পাঠানো যাচাইকরণ কোড দিন", "Enter the verification code for your email"))
        when (state.phase) {
            ContactState.LOADING -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            ContactState.NO_SESSION -> AuthReferenceStatus(zText("বর্তমান অ্যাকাউন্ট নিশ্চিত করতে লগইন করুন।", "Sign in to confirm your current account."))
            ContactState.MISSING -> AuthReferenceStatus(zText("যাচাই করার মতো বর্তমান যোগাযোগ নেই। অ্যাকাউন্টের যোগাযোগ পরিবর্তন এখানে উপলব্ধ নয়।", "There is no current contact to verify. Contact replacement is not available here."))
            ContactState.FAILURE -> Unit
            ContactState.READY, ContactState.CONFIRMED -> {
                val target = state.target.orEmpty()
                Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(if (phone) zText("মোবাইল নম্বর", "Mobile number") else zText("ইমেইল", "Email"), Modifier.weight(1f),
                            fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(maskRegistrationContact(target, !english), fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    }
                }
                if (confirmed) {
                    AuthReferenceStatus(zText("সার্ভারে যাচাইকরণ নিশ্চিত হয়েছে।", "Verification is confirmed by the server."), isError = false)
                } else {
                    AuthCodeEntry(code, { code = it }, enabled = fresh && !busy, tag = "current-contact-code")
                    if (state.fixture) AuthReferenceStatus(zText("পরীক্ষামূলক সার্ভার কোনো বার্তা পাঠায়নি।", "The test server did not send a message."), isError = false)
                    if (state.error == ContactError.UNKNOWN) AuthReferenceLink(zText("বর্তমান যাচাইয়ের অবস্থা দেখুন", "Check verification status"), vm::load, enabled = !busy)
                    AuthReferenceLink(
                        if (seconds > 0) zText("আবার অনুরোধ করতে ", "Request again in ") + LocalZylodLanguage.current.digits(seconds.toString()) + zText(" সেকেন্ড", " seconds")
                        else if (fresh) zText("আবার কোড পাঠান", "Resend code") else zText("কোড পাঠান", "Send code"),
                        vm::send, enabled = !busy && seconds == 0L, modifier = Modifier.testTag("current-contact-send"),
                    )
                }
                AuthReferenceLink(if (phone) zText("নম্বর পরিবর্তন", "Change mobile number") else zText("ইমেইল সংশোধন", "Change email"), {}, enabled = false)
                Text(zText("যোগাযোগ বদলানোর সুবিধা এখনও উপলব্ধ নয়। বর্তমান তথ্য অপরিবর্তিত থাকবে।",
                    "Contact replacement is not currently available. Your existing contact will remain unchanged."),
                    fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        state.error?.let { error ->
            AuthReferenceStatus(when (error) {
                ContactError.LOAD -> zText("অ্যাকাউন্টের তথ্য লোড হয়নি।", "Could not load account details.")
                ContactError.DELIVERY -> zText("কোড পাঠানো যায়নি। পরে চেষ্টা করুন।", "Could not send the code. Try again later.")
                ContactError.EXPIRED_OR_WRONG -> zText("কোড ভুল অথবা মেয়াদ শেষ।", "Incorrect or expired code.")
                ContactError.RATE_LIMIT -> zText("অনেকবার চেষ্টা করা হয়েছে। অপেক্ষা করুন।", "Too many attempts. Please wait.")
                ContactError.UNKNOWN -> zText("ফল নিশ্চিত হয়নি। আবার কোড নেওয়ার আগে বর্তমান অবস্থা দেখুন।", "The result is uncertain. Check current status before requesting another code.")
                ContactError.CHANGED -> zText("অ্যাকাউন্টের তথ্য পরিবর্তিত হয়েছে। আবার লোড করুন।", "Account details changed. Reload them.")
            })
        }
    }
}
