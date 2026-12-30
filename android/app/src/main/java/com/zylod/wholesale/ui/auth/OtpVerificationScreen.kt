package com.zylod.wholesale.ui.auth

import android.content.Context
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.ProfileHydrator
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.session.PendingRegistration
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal data class OtpUiState(
    val loading: Boolean = false,
    val resending: Boolean = false,
    val completedRegister: Boolean = false,
    val error: String? = null,
    val restartReview: Boolean = false,
    val unknownRegistration: Boolean = false,
    val now: Long = SystemClock.elapsedRealtime(),
)

internal class OtpViewModel(private val appContext: Context) : ViewModel() {
    private val _state = MutableStateFlow(OtpUiState())
    val state: StateFlow<OtpUiState> = _state
    fun tickCountdown() { _state.update { it.copy(now = SystemClock.elapsedRealtime()) } }
    fun resend() {
        val pending = PendingRegistration.get() ?: return
        val prior = _state.value
        if (prior.loading || prior.resending || prior.unknownRegistration || prior.restartReview ||
            prior.completedRegister || SystemClock.elapsedRealtime() < pending.resendElapsed) return
        _state.update { it.copy(resending = true, error = null) }
        viewModelScope.launch {
            try {
                val response = ApiClient.authApi(pending.origin).otpSend(OtpSendRequest(pending.target, "register"))
                if (!response.isSuccessful) {
                    val retry = response.headers()["Retry-After"]?.toLongOrNull()?.coerceIn(1L, 3600L)
                    if (retry != null && PendingRegistration.get() === pending) {
                        PendingRegistration.set(pending.copy(resendElapsed = SystemClock.elapsedRealtime() + retry * 1000L))
                    }
                    _state.update { it.copy(resending = false, error = registrationError(response.code(), parseErrorBody(response.errorBody()).code)) }
                    return@launch
                }
                val body = response.body()
                val duration = challengeDuration(body, response.headers().getDate("Date")?.time ?: System.currentTimeMillis())
                if (duration == null) {
                    if (PendingRegistration.get() === pending) PendingRegistration.clear()
                    _state.update { it.copy(resending = false, restartReview = true, error = "নতুন কোডের মেয়াদ নিশ্চিত হয়নি। আবার শুরু করুন।") }
                    return@launch
                }
                if (PendingRegistration.get() !== pending) return@launch
                val now = SystemClock.elapsedRealtime()
                PendingRegistration.set(pending.copy(expiresElapsed = now + duration, resendElapsed = now + 60_000L,
                    fixture = !body?.otpCode.isNullOrBlank() || !body?.devCode.isNullOrBlank()))
                _state.update { it.copy(resending = false, now = now) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (PendingRegistration.get() === pending) {
                    PendingRegistration.set(pending.copy(expiresElapsed = 0L, resendElapsed = SystemClock.elapsedRealtime() + 60_000L))
                }
                _state.update { it.copy(resending = false, error = "নতুন কোড পাঠানোর ফল নিশ্চিত হয়নি। অপেক্ষা করে আবার অনুরোধ করুন।") }
            }
        }
    }
    fun verify(code: String) {
        val pending = PendingRegistration.get() ?: return
        val accepted = pending.consent ?: return
        val prior = _state.value
        if (prior.loading || prior.resending || prior.restartReview || prior.unknownRegistration || prior.completedRegister) return
        if (!Regex("[0-9]{6}").matches(code) || SystemClock.elapsedRealtime() >= pending.expiresElapsed) {
            _state.update { it.copy(error = "সঠিক ছয় সংখ্যার বর্তমান কোড দিন।") }; return
        }
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            var registrationAttempted = false
            try {
                val api = ApiClient.authApi(pending.origin)
                val response = api.otpVerify(OtpVerifyRequest(pending.target, code, "register"))
                if (!response.isSuccessful) {
                    _state.update { it.copy(loading = false, error = if (response.code() == 401)
                        "কোড ভুল অথবা মেয়াদোত্তীর্ণ। আবার চেষ্টা করুন অথবা নতুন কোড নিন।"
                    else registrationError(response.code(), parseErrorBody(response.errorBody()).code)) }
                    return@launch
                }
                val verified = response.body()
                val proof = verified?.takeIf { it.success && it.verified }?.registrationProof?.takeIf { it.isNotBlank() }
                if (proof == null || PendingRegistration.get() !== pending) {
                    PendingRegistration.clear()
                    _state.update { it.copy(loading = false, restartReview = true, error = "পরিচয়ের যাচাই নিশ্চিত হয়নি। আবার শুরু করুন।") }
                    return@launch
                }
                registrationAttempted = true
                val registered = api.register(RegisterRequest(
                    userType = pending.userType,
                    authProvider = if (pending.phone != null) "phone_otp" else "email",
                    email = pending.email, phone = pending.phone, password = pending.password,
                    fullName = pending.fullName, businessName = pending.businessName, businessType = pending.businessType,
                    registrationProof = proof, registrationConsent = accepted,
                ))
                if (!registered.isSuccessful) {
                    val code = parseErrorBody(registered.errorBody()).code
                    PendingRegistration.clear()
                    val ambiguous = registered.code() >= 500 && code != "REGISTRATION_POLICIES_UNAVAILABLE"
                    _state.update { it.copy(loading = false, restartReview = !ambiguous, unknownRegistration = ambiguous,
                        error = if (ambiguous) "অ্যাকাউন্টের ফল নিশ্চিত নয়। নতুন নিবন্ধন না করে লগইন করে দেখুন।"
                        else registrationError(registered.code(), code)) }
                    return@launch
                }
                PendingRegistration.clear()
                val body = registered.body()
                val user = body?.user
                val token = body?.token
                val contactMatches = user != null && user.userType == "buyer" &&
                    (if (pending.phone != null) user.phone == pending.phone && user.isPhoneVerified
                    else user.email == pending.email && user.isEmailVerified)
                if (registered.code() != 201 || body?.success != true || user == null || token.isNullOrBlank() ||
                    !contactMatches || body.registrationConsent?.matches(accepted) != true) {
                    _state.update { it.copy(loading = false, unknownRegistration = true,
                        error = "অ্যাকাউন্ট ও সম্মতির ফল পুরোপুরি নিশ্চিত হয়নি। নতুন নিবন্ধন না করে লগইন করে দেখুন।") }
                    return@launch
                }
                val seed = user.toUserProfileSeed()
                SessionManager.setSession(token, ApiClient.json.encodeToString(UserProfileSeed.serializer(), seed))
                ProfileHydrator.refresh(pending.origin)
                _state.update { it.copy(loading = false, completedRegister = true) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (registrationAttempted) PendingRegistration.clear()
                else if (PendingRegistration.get() === pending) {
                    PendingRegistration.set(pending.copy(expiresElapsed = 0L, resendElapsed = SystemClock.elapsedRealtime() + 60_000L))
                }
                _state.update { it.copy(loading = false, unknownRegistration = registrationAttempted,
                    error = if (registrationAttempted) "অ্যাকাউন্টের ফল নিশ্চিত নয়। নতুন নিবন্ধন না করে লগইন করে দেখুন।"
                    else "কোড যাচাইয়ের ফল জানা যায়নি। অপেক্ষা করে নতুন কোড নিন।") }
            }
        }
    }
}
private class OtpVmFactory(private val context: Context) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = OtpViewModel(context) as T
}

@Suppress("UNUSED_PARAMETER")
@Composable
fun OtpVerificationScreen(
    flow: String,
    target: String,
    onCompletedRegister: () -> Unit,
    onRegisterFailed: () -> Unit,
    onCompletedLogin: () -> Unit,
    onResetToken: (String) -> Unit,
    onBack: () -> Unit,
    onHelp: (() -> Unit)? = null,
    onLogin: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    val vm: OtpViewModel = viewModel(factory = OtpVmFactory(context.applicationContext))
    val state by vm.state.collectAsStateWithLifecycle()
    val english = LocalZylodLanguage.current.code == "en"
    val pending = PendingRegistration.get().takeIf { flow == "register" }
    var code by remember { mutableStateOf("") }
    var resendReview by remember { mutableStateOf(false) }
    var discard by remember { mutableStateOf(false) }
    val busy = state.loading || state.resending
    val back = { if (!busy) {
        if (pending != null && !state.completedRegister) discard = true
        else if (state.unknownRegistration) (onLogin ?: onRegisterFailed)()
        else if (state.restartReview) onRegisterFailed()
        else onBack()
    } }
    BackHandler(onBack = back)
    LaunchedEffect(Unit) { while (true) { vm.tickCountdown(); delay(1000) } }
    LaunchedEffect(pending?.expiresElapsed) { code = "" }
    LaunchedEffect(state.completedRegister) { if (state.completedRegister) onCompletedRegister() }
    val fresh = pending != null && state.now < pending.expiresElapsed
    val seconds = pending?.let { ((it.resendElapsed - state.now).coerceAtLeast(0L) + 999L) / 1000L } ?: 0L
    AuthReferenceFrame(
        title = "", onBack = back, onMore = onHelp,
        action = if (state.unknownRegistration) zText("লগইন করুন", "Log in") else if (pending == null || state.restartReview) zText("ফিরে যান", "Go back") else zText("যাচাই করুন", "Verify"),
        onAction = {
            if (state.unknownRegistration) (onLogin ?: onRegisterFailed)()
            else if (state.restartReview) onRegisterFailed()
            else if (pending == null) onBack()
            else vm.verify(code)
        },
        enabled = !state.completedRegister && (pending == null || state.restartReview || state.unknownRegistration || (fresh && code.length == 6 && !busy)),
        busy = busy,
    ) {
        AuthReferenceHead(zText("ওটিপি যাচাই", "OTP verification"), if (pending?.phone != null) zText("আপনার মোবাইলে পাঠানো ৬ সংখ্যার কোড দিন", "Enter the six-digit code for your mobile")
            else zText("আপনার ইমেইলে পাঠানো ৬ সংখ্যার কোড দিন", "Enter the six-digit code for your email"))
        if (state.completedRegister) {
            AuthReferenceStatus(zText("অ্যাকাউন্ট তৈরি হয়েছে।", "Account created."), isError = false)
        } else if (pending == null) {
            AuthReferenceStatus(state.error?.let { registrationErrorLabel(it, english) } ?: if (flow == "register") zText("যাচাইকরণের অনুরোধ নেই। আবার নিবন্ধন শুরু করুন।", "No pending verification. Start registration again.")
                else zText("এই পথে ওটিপি যাচাই উপলব্ধ নয়। পূর্বের নিরাপদ পদ্ধতিতে ফিরে যান।", "OTP verification is unavailable here. Return to the previous method."))
        } else {
            Surface(
                shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth(),
            ) {
                Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (pending.fixture) zText("পরীক্ষামূলক প্রাপক", "Test recipient") else zText("কোড পাঠানোর প্রাপক", "Code recipient"), Modifier.weight(1f),
                        color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
                    Text(maskRegistrationContact(pending.target, !english), fontSize = 13.sp, fontWeight = FontWeight.Medium)
                }
            }
            if (pending.fixture) AuthReferenceStatus(zText("পরীক্ষামূলক সার্ভার কোনো বার্তা পাঠায়নি।", "The test server did not send a message."), isError = false)
            AuthCodeEntry(code, { code = it }, enabled = fresh && !busy)
            if (!fresh) AuthReferenceStatus(zText("বর্তমান কোডের মেয়াদ নেই। নতুন কোড নিন।", "This code is no longer current. Request a new code."))
            Surface(
                onClick = { resendReview = true },
                enabled = !busy && seconds == 0L && !state.restartReview && !state.unknownRegistration,
                shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("register-otp-resend"),
            ) {
                Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(zText("পুনরায় পাঠান", "Resend"), fontSize = 14.sp, fontWeight = FontWeight.Bold)
                        Text(if (state.resending) zText("পাঠানো হচ্ছে…", "Sending…") else if (seconds > 0) zText("আবার অনুরোধ করতে ", "Request again in ") + LocalZylodLanguage.current.digits(seconds.toString()) + zText(" সেকেন্ড অপেক্ষা করুন", " seconds") else zText("নতুন কোডের অনুরোধ করুন", "Request a new code"),
                            fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text("›")
                }
            }
            AuthReferenceLink(zText("যোগাযোগের তথ্য সংশোধন", "Edit contact details"), back, enabled = !busy)
            state.error?.let { AuthReferenceStatus(registrationErrorLabel(it, english)) }
        }
    }
    if (discard) AlertDialog(
        onDismissRequest = { discard = false },
        title = { Text(zText("যোগাযোগের তথ্য বদলাবেন?", "Change contact details?")) },
        text = { Text(zText("আগের কোড আর ব্যবহার করা হবে না।", "The earlier code will no longer be used.")) },
        confirmButton = { TextButton(onClick = { PendingRegistration.clear(); discard = false; onBack() }) { Text(zText("ফিরে যান", "Go back")) } },
        dismissButton = { TextButton(onClick = { discard = false }) { Text(zText("এখানে থাকুন", "Stay here")) } },
    )
    if (resendReview && pending != null) AlertDialog(
        onDismissRequest = { resendReview = false },
        title = { Text(zText("কোড পুনঃপাঠ", "Resend code")) },
        text = { Text(zText("প্রাপক: ", "Recipient: ") + maskRegistrationContact(pending.target, !english) + zText("\nআগের কোডের বদলে নতুন কোডের অনুরোধ করা হবে।", "\nA new code will replace the previous code.")) },
        confirmButton = { TextButton(onClick = { resendReview = false; code = ""; vm.resend() }) { Text(zText("পুনরায় পাঠান", "Resend")) } },
        dismissButton = { TextButton(onClick = { resendReview = false }) { Text(zText("বাতিল", "Cancel")) } },
    )
}
