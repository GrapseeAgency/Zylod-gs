package com.zylod.wholesale.ui.auth

import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AdminPanelSettings
import androidx.compose.material.icons.outlined.Shield
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.AuthApi
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.SuspensionDto
import com.zylod.wholesale.data.api.TwoFactorVerifyRequest
import com.zylod.wholesale.data.api.TwoFactorVerifyResponse
import com.zylod.wholesale.data.api.UserProfileSeed
import com.zylod.wholesale.data.api.parseErrorBody
import com.zylod.wholesale.data.api.toUserProfileSeed
import com.zylod.wholesale.data.session.ProfileHydrator
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.session.PendingNativeAuth
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.testTag
import androidx.activity.compose.BackHandler
import com.zylod.wholesale.ui.components.AuthScaffold
import com.zylod.wholesale.ui.components.ErrorBanner
import com.zylod.wholesale.ui.components.OtpInputBox
import com.zylod.wholesale.ui.components.ZylodButton
import com.zylod.wholesale.ui.components.ZylodEntrance
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString

/**
 * Two-factor authentication (spec §3.7) — completes the withheld login:
 * POST /api/auth/2fa/verify {userId, code, method:'authenticator'} →
 * {token, user} → session → home. Wrong-code errors surface inline; the
 * ACCOUNT_SUSPENDED branch routes to the suspended screen; cancel returns to
 * login (web two-factor-auth-page.tsx:158-228).
 */
data class TwoFactorUiState(
    val submitting: Boolean = false,
    val error: String? = null,
    val loggedIn: Boolean = false,
    val challengeExpired:Boolean=false,
    val suspended: SuspensionDto? = null,
)

class TwoFactorViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(TwoFactorUiState())
    val state: StateFlow<TwoFactorUiState> = _state

    private var baseUrl: String? = null

    fun consumeLoggedIn() {
        _state.update { it.copy(loggedIn = false) }
    }

    fun consumeSuspended() {
        _state.update { it.copy(suspended = null) }
    }

    fun verify(userId: String, code: String) {
        val canonical=asciiAuthDigits(code)
        if (!canonical.matches(Regex("[0-9]{6}"))) {
            _state.update { it.copy(error = "ছয় সংখ্যার কোড দিন।") }
            return
        }
        if (userId.isBlank()) {
            _state.update { it.copy(error = "প্রথম ধাপের সেশন নেই। আবার লগইন করুন।") }
            return
        }
        // t280 4-a#6: entry guard — a double-tap fired two 2FA verify POSTs.
        if (_state.value.submitting) return
        viewModelScope.launch {
            _state.update { it.copy(submitting = true, error = null) }
            try {
                val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
                val challenge=PendingNativeAuth.forUser(userId,base)
                if(challenge==null){_state.update{it.copy(submitting=false,challengeExpired=true,error="যাচাইয়ের সময় শেষ বা সেশন নেই। আবার লগইন করুন।")};return@launch}
                val api: AuthApi = ApiClient.authApi(base)
                val response = api.twoFactorVerify(
                    TwoFactorVerifyRequest(userId = userId, code = canonical, method = "authenticator",challengeToken=challenge.token),
                )
                if (!response.isSuccessful) {
                    val err = parseErrorBody(response.errorBody())
                    if (err.code == "ACCOUNT_SUSPENDED") {
                        val details=err.suspension ?: SuspensionDto()
                        PendingNativeAuth.recordSuspension(err.accountStatus,details)
                        PendingNativeAuth.clearChallenge()
                        _state.update { it.copy(submitting = false, suspended = details) }
                        return@launch
                    }
                    if(response.code()==401||err.code=="LOGIN_CHALLENGE_REQUIRED"){
                        PendingNativeAuth.clearChallenge();_state.update{it.copy(submitting=false,challengeExpired=true,error="যাচাইয়ের সময় শেষ। আবার লগইন করুন।")}
                    }else _state.update { it.copy(submitting = false, error = if(response.code()==400)"কোড মিলছে না। আবার চেষ্টা করুন।" else if(response.code()==429)"চেষ্টার সীমা শেষ। কিছুক্ষণ অপেক্ষা করুন।" else "যাচাই সম্পন্ন হয়নি। আবার চেষ্টা করুন।") }
                    return@launch
                }
                val data: TwoFactorVerifyResponse = response.body() ?: TwoFactorVerifyResponse()
                val user = data.user
                val token = data.token
                if (data.success && user!=null && user.id==userId && !token.isNullOrBlank() && user.accountStatus=="active") {
                    PendingNativeAuth.clearChallenge()
                    SessionManager.setSession(
                        token,
                        ApiClient.json.encodeToString(UserProfileSeed.serializer(), user.toUserProfileSeed()),
                    )
                    ProfileHydrator.refresh(base)
                    _state.update { it.copy(submitting = false, loggedIn = true) }
                } else {
                    _state.update { it.copy(submitting = false, error = "নিরাপদ সেশন নিশ্চিত হয়নি। আবার লগইন করুন।") }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                _state.update { it.copy(submitting = false, error = "যাচাইয়ের ফল নিশ্চিত করা যায়নি। সংযোগ দেখে পুনরায় প্রবেশ করুন।") }
            }
        }
    }
}

private class TwoFactorVmFactory(private val context: Context) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = TwoFactorViewModel(context) as T
}

@Composable
fun TwoFactorAuthScreen(
    userId:String,onAuthenticated:()->Unit,onSuspended:(reason:String,reference:String,suspendedAt:String)->Unit,onCancel:()->Unit,
){
    val context=LocalContext.current
    val vm:TwoFactorViewModel=viewModel(factory=TwoFactorVmFactory(context.applicationContext))
    val state by vm.state.collectAsStateWithLifecycle()
    var code by remember{mutableStateOf("")}
    var alternative by remember{mutableStateOf(false)}
    val cancel={PendingNativeAuth.clearChallenge();code="";onCancel()}
    BackHandler(onBack=cancel)
    LaunchedEffect(state.loggedIn){if(state.loggedIn){code="";vm.consumeLoggedIn();onAuthenticated()}}
    LaunchedEffect(state.suspended){state.suspended?.let{vm.consumeSuspended();onSuspended("","","")}}
    val active=PendingNativeAuth.pendingForUser(userId)&&!state.challengeExpired
    AuthReferenceFrame("দুই ধাপের যাচাই",cancel,if(state.submitting)"যাচাই চলছে…" else if(active)"প্রবেশ করুন" else "আবার লগইন করুন",
        onAction={if(active)vm.verify(userId,code)else cancel()},enabled=!active||code.length==6,busy=state.submitting,onMore={alternative=true},modifier=Modifier.testTag("design-010-two-factor")){
        AuthReferenceHead("দুই ধাপের যাচাই","নিরাপত্তার জন্য দ্বিতীয় যাচাইকরণ সম্পন্ন করুন")
        if(active){
            Surface(color=MaterialTheme.colorScheme.surface,shape=androidx.compose.foundation.shape.RoundedCornerShape(10.dp),border=androidx.compose.foundation.BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
                Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                    Text("প্রমাণীকরণ অ্যাপ",Modifier.weight(1f),fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("৬ সংখ্যার কোড",fontWeight=FontWeight.Bold,fontSize=13.sp)
                }
            }
            AuthCodeEntry(code,{code=it},enabled=!state.submitting,tag="two-factor-code")
            state.error?.let{AuthReferenceStatus(it)}
            OutlinedCard(onClick={alternative=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("two-factor-other-method")){
                Column(Modifier.padding(12.dp)){Text("অন্য উপায় চেষ্টা করুন",fontWeight=FontWeight.Bold);Text("ব্যাকআপ কোড বর্তমানে সমর্থিত নয়",fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)}
            }
        }else AuthReferenceStatus(state.error?:"প্রথম ধাপের নিরাপদ সেশন পাওয়া যায়নি। আবার লগইন করুন।")
    }
    if(alternative){
        AlertDialog(onDismissRequest={alternative=false},title={Text("বিকল্প যাচাই")},text={
            Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
                Text("প্রমাণীকরণ অ্যাপ · সক্রিয়",fontWeight=FontWeight.Bold)
                Text("ব্যাকআপ কোড · এই লগইন সেবায় এখনো সমর্থিত নয়। কোড সংগ্রহ বা জমা দেওয়া হবে না।",color=MaterialTheme.colorScheme.onSurfaceVariant)
                Text("অ্যাক্সেস না থাকলে অ্যাকাউন্ট পুনরুদ্ধারের জন্য নিরাপদ সহায়তা নিন।")
            }
        },confirmButton={TextButton(onClick={alternative=false}){Text("নির্বাচন করুন")}},
            dismissButton={TextButton(onClick=cancel){Text("লগইনে ফিরুন")}})
    }
}
