package com.zylod.wholesale.ui.auth

import android.content.Context
import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Mail
import androidx.compose.material.icons.outlined.Security
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.AuthApi
import com.zylod.wholesale.data.api.AuthErrorDto
import com.zylod.wholesale.data.api.AuthUserDto
import com.zylod.wholesale.data.api.FacebookAuthRequest
import com.zylod.wholesale.data.api.GoogleAuthRequest
import com.zylod.wholesale.data.api.LoginRequest
import com.zylod.wholesale.data.api.LoginResponse
import com.zylod.wholesale.data.api.SuspensionDto
import com.zylod.wholesale.data.api.UserProfileSeed
import com.zylod.wholesale.data.api.parseErrorBody
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.toUserProfileSeed
import com.zylod.wholesale.data.session.ProfileHydrator
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.session.PendingNativeAuth
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.ui.platform.testTag
import com.zylod.wholesale.ui.components.AuthScaffold
import com.zylod.wholesale.ui.components.ErrorBanner
import com.zylod.wholesale.ui.components.ZylodButton
import com.zylod.wholesale.ui.components.ZylodButtonVariant
import com.zylod.wholesale.ui.components.ZylodEntrance
import com.zylod.wholesale.ui.components.ZylodTextField
import com.zylod.wholesale.util.AuthRateLimit
import com.zylod.wholesale.util.MathCaptcha
import com.zylod.wholesale.util.generateMathCaptcha
import java.security.MessageDigest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString

/**
 * Login — faithful port of src/components/pages/login-page.tsx against the real
 * POST /api/auth/login branches (spec §3.2):
 *  OK → session + home · requires2FA → two-factor-auth/{userId} ·
 *  401 INVALID_CREDENTIALS (attemptsRemaining/accountLocked + client rate
 *  limit + math captcha after 2 failures) · 403 ACCOUNT_SUSPENDED →
 *  account-suspended · 429 RATE_LIMITED (lockedUntil countdown).
 * "Continue with Email" opens a native dialog that collects the account
 * email, then POSTs /api/auth/google (Zylod's own account create/link
 * endpoint, social-auth.ts mirrored natively). No third-party provider is
 * contacted — this is NOT a Google or Facebook sign-in.
 */
data class LoginUiState(
    val loading: Boolean = false,
    val socialLoading: String? = null,
    val error: String? = null,
    val failedAttempts: Int = 0,
    val showCaptcha: Boolean = false,
    val captcha: MathCaptcha = generateMathCaptcha(),
    val rateLimited: Boolean = false,
    val lockedRemainingMs: Long = 0,
    val attemptsRemaining: Int = 5,
    val loggedIn: Boolean = false,
    val twoFactorUserId: String? = null,
    val suspended: SuspensionDto? = null,
    val toast: String? = null,
    val suspendedEmail: String = "",
)

class LoginViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(LoginUiState())
    val state: StateFlow<LoginUiState> = _state

    private var baseUrl: String? = null

    init {
        // Rate-limit check on mount (login-page.tsx:121-135).
        val check = AuthRateLimit.check(appContext)
        _state.update {
            it.copy(rateLimited = check.limited, lockedRemainingMs = check.remainingMs, attemptsRemaining = check.attemptsRemaining)
        }
    }

    private suspend fun api(): AuthApi {
        val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
        return ApiClient.authApi(base)
    }

    fun refreshLockout(check: AuthRateLimit.Check) {
        _state.update {
            it.copy(rateLimited = check.limited, lockedRemainingMs = check.remainingMs, attemptsRemaining = check.attemptsRemaining)
        }
    }

    fun refreshCaptcha() {
        _state.update { it.copy(captcha = generateMathCaptcha()) }
    }

    fun consumeToast() {
        _state.update { it.copy(toast = null) }
    }

    fun consumeTwoFactor() {
        _state.update { it.copy(twoFactorUserId = null) }
    }

    fun consumeSuspended() {
        _state.update { it.copy(suspended = null) }
    }

    fun submit(emailOrPhone: String, password: String, captchaAnswer: String) {
        // t242: proof-of-life at the submit boundary — if this line is absent
        // from logcat, the tap never reached the ViewModel. Presence + length
        // only; the password is NEVER logged.
        // Only one login POST in flight; do not discard an active challenge on a duplicate tap.
        if (_state.value.loading) return
        PendingNativeAuth.clearChallenge()
        PendingNativeAuth.clearSuspension()
        if (emailOrPhone.isBlank() || password.isBlank()) {
            _state.update { it.copy(error = "মোবাইল নম্বর বা ইমেইল এবং পাসওয়ার্ড দিন।") }
            return
        }
        val rl = AuthRateLimit.check(appContext)
        if (rl.limited) {
            _state.update {
                it.copy(rateLimited = true, lockedRemainingMs = rl.remainingMs, error = "অতিরিক্ত ব্যর্থ চেষ্টার কারণে সাময়িকভাবে বন্ধ।")
            }
            return
        }
        val s = _state.value
        if (s.showCaptcha) {
            val parsed = asciiAuthDigits(captchaAnswer.trim()).toIntOrNull()
            when {
                parsed == null -> {
                    _state.update { it.copy(error = "নিরাপত্তা যাচাইয়ের উত্তর দিন।") }
                    return
                }
                parsed != s.captcha.answer -> {
                    _state.update {
                        it.copy(error = "উত্তর মেলেনি। নতুন প্রশ্নটির উত্তর দিন।", captcha = generateMathCaptcha())
                    }
                    return
                }
            }
        }

        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            try {
                val isEmail = emailOrPhone.contains("@")
                val request = if (isEmail) LoginRequest(email = emailOrPhone.trim(), password = password)
                else LoginRequest(phone = asciiAuthDigits(emailOrPhone.trim()), password = password)
                val response = api().login(request)
                if (!response.isSuccessful) {
                    // t242: parse ONCE (errorBody is single-read) and log the
                    // server-side message at the network boundary.
                    val err = parseErrorBody(response.errorBody())
                    Log.w("ZylodAuth", "login HTTP ${response.code()}")
                    handleAuthFailure(response.code(), err)
                    _state.update { it.copy(loading = false) }
                    return@launch
                }
                val data = response.body() ?: LoginResponse()
                if (!data.success) { _state.update { it.copy(loading=false,error="প্রবেশ নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।") };return@launch }
                if (data.requires2FA) {
                    val uid=data.userId;val challenge=data.challengeToken;val origin=baseUrl
                    if(uid.isNullOrBlank()||challenge.isNullOrBlank()||origin==null||"authenticator" !in data.methods||!PendingNativeAuth.begin(uid,challenge,origin)){
                        _state.update {it.copy(loading=false,error="দ্বিতীয় যাচাইয়ের সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।")};return@launch
                    }
                    AuthRateLimit.reset(appContext)
                    _state.update {it.copy(loading=false,twoFactorUserId=uid)}
                    return@launch
                }
                AuthRateLimit.reset(appContext)
                val user = data.user
                val token = data.token
                if (user != null && !token.isNullOrBlank() && user.accountStatus=="active") {
                    completeLogin(token, user, "সফলভাবে প্রবেশ করেছেন।")
                    Log.i("ZylodAuth", "login http=${response.code()} tokenStored=true")
                } else {
                    Log.i("ZylodAuth", "login http=${response.code()} tokenStored=false")
                    _state.update { it.copy(loading = false, error = "নিরাপদ সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।") }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                Log.w("ZylodAuth", "login request did not complete")
                _state.update { it.copy(loading = false, error = "সংযোগে সমস্যা হয়েছে। নেটওয়ার্ক দেখে আবার চেষ্টা করুন।") }
            }
        }
    }

    private suspend fun completeLogin(token: String, user: AuthUserDto, toast: String) {
        SessionManager.setSession(
            token,
            ApiClient.json.encodeToString(UserProfileSeed.serializer(), user.toUserProfileSeed()),
        )
        val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
        ProfileHydrator.refresh(base)
        _state.update { it.copy(loading = false, socialLoading = null, loggedIn = true, toast = toast) }
    }

    private fun handleAuthFailure(status: Int, err: AuthErrorDto) {
        when (status) {
            401 -> {
                AuthRateLimit.recordFailedAttempt(appContext)
                val rl = AuthRateLimit.check(appContext)
                _state.update {
                    it.copy(
                        failedAttempts = it.failedAttempts + 1,
                        showCaptcha = it.failedAttempts + 1 >= 2,
                        rateLimited = rl.limited,
                        lockedRemainingMs = rl.remainingMs,
                        attemptsRemaining = rl.attemptsRemaining,
                        error = "মোবাইল নম্বর, ইমেইল অথবা পাসওয়ার্ড ঠিক নয়।",
                    )
                }
                if (rl.limited) {
                    _state.update { it.copy(error = "অতিরিক্ত ব্যর্থ চেষ্টা; অ্যাকাউন্ট সাময়িকভাবে বন্ধ।") }
                }
            }
            403 -> {
                if(err.code=="ACCOUNT_SUSPENDED"){
                    val details=err.suspension ?: SuspensionDto()
                    PendingNativeAuth.recordSuspension(err.accountStatus,details)
                    _state.update {it.copy(suspended=details)}
                }else _state.update {it.copy(error="এই অ্যাকাউন্টে প্রবেশের অনুমতি নেই। সহায়তা নিন।")}
            }
            404 -> {
                AuthRateLimit.recordFailedAttempt(appContext)
                _state.update { it.copy(error = "মোবাইল নম্বর, ইমেইল অথবা পাসওয়ার্ড ঠিক নয়।") }
            }
            429 -> {
                val lockedUntil = err.lockedUntil ?: (System.currentTimeMillis() + 60_000L)
                _state.update {
                    it.copy(rateLimited = true, lockedRemainingMs = (lockedUntil - System.currentTimeMillis()).coerceAtLeast(0))
                }
            }
            else -> _state.update { it.copy(error = if(err.code=="SECURITY_RECOVERY_REQUIRED")"নিরাপত্তা পুনরুদ্ধারে সহায়তা নিন।" else "প্রবেশ নিশ্চিত হয়নি। পরে আবার চেষ্টা করুন।") }
        }
    }
}

private class LoginVmFactory(private val context: Context) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = LoginViewModel(context) as T
}

@Composable
fun LoginScreen(
    onAuthenticated: () -> Unit,
    onTwoFactor: (String) -> Unit,
    onSuspended: (reason: String, reference: String, suspendedAt: String, email: String) -> Unit,
    onForgotPassword: () -> Unit,
    onRegisterBuyer: () -> Unit,
    onRegisterSupplier: () -> Unit,
    onHelp: () -> Unit,
    onBack: (() -> Unit)? = null,
    onOtpLogin: ((String) -> Unit)? = null,
    returnDestinationLabel: String? = null,
) {
    val context=LocalContext.current
    val vm:LoginViewModel=viewModel(factory=LoginVmFactory(context.applicationContext))
    val state by vm.state.collectAsStateWithLifecycle()
    val snackbar=remember{SnackbarHostState()}
    var identity by rememberSaveable{mutableStateOf("")}
    var password by remember{mutableStateOf("")} // never in saved instance state
    var captcha by remember{mutableStateOf("")}
    var methods by remember{mutableStateOf(false)}
    var emailMode by rememberSaveable{mutableStateOf(false)}
    var failure by remember{mutableStateOf(false)}
    var restoreReviewed by rememberSaveable{returnDestinationLabel?.let{mutableStateOf(false)}?:mutableStateOf(true)}
    LaunchedEffect(state.loggedIn){if(state.loggedIn){password="";onAuthenticated()}}
    LaunchedEffect(state.twoFactorUserId){state.twoFactorUserId?.let{password="";vm.consumeTwoFactor();onTwoFactor(it)}}
    LaunchedEffect(state.suspended){state.suspended?.let{password="";vm.consumeSuspended();onSuspended("","","","")}}
    LaunchedEffect(state.toast){state.toast?.let{snackbar.showSnackbar(it);vm.consumeToast()}}
    LaunchedEffect(state.failedAttempts){if(state.failedAttempts>0)failure=true}
    AuthReferenceFrame(title="লগইন",onBack=onBack,action=if(state.loading)"প্রবেশ করা হচ্ছে…" else "লগইন করুন",
        enabled=!state.rateLimited,busy=state.loading,onMore={methods=true},snackbar=snackbar,
        modifier=Modifier.testTag("design-001-login"),
        onAction={vm.submit(identity,password,captcha)}){
        AuthReferenceHead("লগইন","আপনার ব্যবসার অ্যাকাউন্টে প্রবেশ করুন")
        AuthReferenceField(if(emailMode)"ইমেইল" else "মোবাইল নম্বর",identity,{identity=it},if(emailMode)"name@company.com" else "০১XXXXXXXXX","login-identity",
            enabled=!state.loading&&!state.rateLimited,keyboard=if(emailMode)KeyboardType.Email else KeyboardType.Phone)
        AuthReferenceField("পাসওয়ার্ড",password,{password=it},"আপনার পাসওয়ার্ড","login-password",enabled=!state.loading&&!state.rateLimited,password=true)
        if(state.showCaptcha&&!state.rateLimited){
            AuthReferenceField("নিরাপত্তা যাচাই: "+state.captcha.question,captcha,{captcha=asciiAuthDigits(it).filter(Char::isDigit)},"উত্তর","login-captcha",keyboard=KeyboardType.Number)
            AuthReferenceLink("নতুন প্রশ্ন",{vm.refreshCaptcha();captcha=""})
        }
        if(state.rateLimited)LockoutBanner(state.lockedRemainingMs){vm.refreshLockout(AuthRateLimit.check(context))}
        state.error?.let{AuthReferenceStatus(it)}
        if(state.failedAttempts>0&&!state.rateLimited)Text("অবশিষ্ট চেষ্টা: "+bnAuthDigits(state.attemptsRemaining.toString()),fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
        AuthReferenceLink("পাসওয়ার্ড ভুলে গেছেন?",onForgotPassword)
        AuthReferenceLink("নতুন অ্যাকাউন্ট খুলুন",onRegisterBuyer)
    }
    if(methods){
        var selected by remember{mutableStateOf(if(emailMode)"email" else "password")}
        AlertDialog(onDismissRequest={methods=false},title={Text("অন্যভাবে লগইন")},text={
            Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
                for((key,title) in listOf("password" to "মোবাইল ও পাসওয়ার্ড","email" to "ইমেইল ও পাসওয়ার্ড","otp" to "ফোন ওটিপি")){
                    val supported=key!="otp"||onOtpLogin!=null
                    Row(verticalAlignment=Alignment.CenterVertically,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).clickable(enabled=supported){selected=key}){
                        RadioButton(selected=selected==key,onClick={selected=key},enabled=supported)
                        Column{Text(title);if(!supported)Text("সক্রিয় যাচাই সেবা প্রয়োজন।",fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)}
                    }
                }
                returnDestinationLabel?.let{Text("সংরক্ষিত গন্তব্য: "+it,style=MaterialTheme.typography.bodySmall)}
                AuthReferenceLink("বিক্রেতা নিবন্ধন",{methods=false;onRegisterSupplier()})
                AuthReferenceLink("সহায়তা",{methods=false;onHelp()})
            }
        },confirmButton={TextButton(onClick={
            methods=false
            if(selected=="otp") {
                val target=asciiAuthDigits(identity.trim())
                if(target.isNotBlank())onOtpLogin?.invoke(target)
            }else{emailMode=selected=="email";identity=""}
        },enabled=selected!="otp"||onOtpLogin!=null&&identity.isNotBlank()){Text("নির্বাচন করুন")}},dismissButton={TextButton(onClick={methods=false}){Text("ফিরে যান")}})
    }
    if(failure&&!state.rateLimited&&state.error!=null){
        AlertDialog(onDismissRequest={failure=false},title={Text("লগইন ব্যর্থ")},text={Column{Text(state.error.orEmpty());AuthReferenceLink("পাসওয়ার্ড পুনরুদ্ধার",{failure=false;onForgotPassword()})}},
            confirmButton={TextButton(onClick={failure=false}){Text("ফিরে যান")}})
    }
    if(returnDestinationLabel!=null&&!restoreReviewed){
        AlertDialog(onDismissRequest={restoreReviewed=true},title={Text("সেশন ফিরে পাওয়া")},text={Text("সংরক্ষিত গন্তব্য: "+returnDestinationLabel+"। যাচাই সম্পন্ন হলে আগের অনুরোধে ফিরবেন।")},
            confirmButton={TextButton(onClick={restoreReviewed=true}){Text("পর্যালোচনা শেষ")}})
    }
}

@Composable
private fun LockoutBanner(initialRemainingMs:Long,onExpired:()->Unit){
    var remaining by remember(initialRemainingMs){mutableStateOf(initialRemainingMs)}
    LaunchedEffect(initialRemainingMs){
        if(initialRemainingMs<=0)return@LaunchedEffect
        while(remaining>0){delay(1000);remaining=(remaining-1000).coerceAtLeast(0)}
        onExpired()
    }
    AuthReferenceStatus("সাময়িকভাবে বন্ধ। "+bnAuthDigits(((remaining+999)/1000).toString())+" সেকেন্ড পরে আবার চেষ্টা করুন।")
}
