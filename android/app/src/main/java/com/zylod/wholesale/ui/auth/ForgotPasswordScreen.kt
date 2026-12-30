package com.zylod.wholesale.ui.auth

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.util.generateMathCaptcha
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

private enum class RecoveryStep { Form, Method, Review, Receipt }
private class RecoveryRequestVm(private val context: Context) : ViewModel() {
    var step by mutableStateOf(RecoveryStep.Form); private set
    var email by mutableStateOf(""); private set
    var captcha by mutableStateOf(generateMathCaptcha()); private set
    var answer by mutableStateOf(""); private set
    var validation by mutableStateOf(""); private set
    private val _busy = MutableStateFlow(false)
    val busy = _busy.asStateFlow()
    var result by mutableStateOf<RecoveryResult?>(null); private set
    private val prefs = context.getSharedPreferences("zylod_forgot_ratelimit", Context.MODE_PRIVATE)
    fun editEmail(v: String) { if (!_busy.value) { email = v; validation = ""; result = null } }
    fun editAnswer(v: String) { if (!_busy.value) { answer = asciiAuthDigits(v).filter { it in '0'..'9' }.take(4); validation = ""; result = null } }
    fun newQuestion() { if (!_busy.value) { captcha = generateMathCaptcha(); answer = ""; validation = "" } }
    fun method() { if (!_busy.value) step = RecoveryStep.Method }
    fun form() { if (!_busy.value) step = RecoveryStep.Form }
    fun review() {
        if (_busy.value) return
        val invalid = when {
            recoveryAddress(email) == null -> "email"
            answer.toIntOrNull() != captcha.answer -> "answer"
            else -> ""
        }
        validation = invalid
        if (invalid.isEmpty()) { result = null; step = RecoveryStep.Review }
    }
    fun submit() {
        if (step != RecoveryStep.Review || _busy.value) return
        val address = recoveryAddress(email) ?: return
        val now = System.currentTimeMillis()
        val count = if (now - prefs.getLong("timestamp", 0) in 0L until 3_600_000L) prefs.getInt("count", 0) else 0
        if (count >= 3) { result = RecoveryResult.RateLimited; return }
        _busy.value = true
        result = null
        viewModelScope.launch {
            try {
                val api = ApiClient.authApi(ServerConfig.resolve(context))
                prefs.edit().putLong("timestamp", now).putInt("count", count + 1).apply()
                val r = api.forgotPassword(ForgotPasswordRequest(email = address))
                result = recoveryResult(r.code(), r.body()?.success == true)
                if (result == RecoveryResult.Acknowledged) { email = ""; answer = ""; step = RecoveryStep.Receipt }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { result = RecoveryResult.Unconfirmed }
            finally { _busy.value = false }
        }
    }
}
private class RecoveryRequestFactory(private val context: Context) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T: ViewModel> create(modelClass: Class<T>): T = RecoveryRequestVm(context) as T
}

@Composable
fun ForgotPasswordScreen(onBack: () -> Unit, onHelp: (() -> Unit)? = null) {
    val context = LocalContext.current.applicationContext
    val vm: RecoveryRequestVm = viewModel(factory = RecoveryRequestFactory(context))
    val lang = LocalZylodLanguage.current
    val t = lang::choose
    val busy by vm.busy.collectAsStateWithLifecycle()
    val back: () -> Unit = {
        if (!busy) { if (vm.step == RecoveryStep.Method || vm.step == RecoveryStep.Review) vm.form() else onBack() }
    }
    BackHandler(enabled = busy || vm.step == RecoveryStep.Method || vm.step == RecoveryStep.Review) { back() }
    val action = when(vm.step) {
        RecoveryStep.Form -> t("অনুরোধ পর্যালোচনা", "Review request")
        RecoveryStep.Method -> t("ইমেইল নির্বাচন করুন", "Use email")
        RecoveryStep.Review -> t("লিংকের অনুরোধ করুন", "Request reset link")
        RecoveryStep.Receipt -> t("ফিরে যান", "Go back")
    }
    AuthReferenceFrame(
        title = t("পাসওয়ার্ড ভুলে গেছেন", "Forgot password"), onBack = back,
        action = action, onAction = { when(vm.step) {
            RecoveryStep.Form -> vm.review()
            RecoveryStep.Method -> vm.form()
            RecoveryStep.Review -> vm.submit()
            RecoveryStep.Receipt -> onBack()
        } }, busy = busy, enabled = vm.result != RecoveryResult.RateLimited || vm.step != RecoveryStep.Review,
        onMore = onHelp, modifier = Modifier.testTag("design-003-recovery"),
    ) {
        when (vm.step) {
            RecoveryStep.Form -> {
                AuthReferenceHead(t("পাসওয়ার্ড ভুলে গেছেন", "Forgot password"), t("অ্যাকাউন্টের ইমেইল লিখুন। যোগ্য হলে ইমেইলে রিসেট লিংক পাওয়া যাবে।", "Enter your account email. If eligible, you can receive a reset link by email."))
                AuthReferenceField(t("ইমেইল", "Email"), vm.email, vm::editEmail, "name@example.com", "recovery-email", keyboard = KeyboardType.Email,
                    error = if (vm.validation == "email") t("সঠিক ইমেইল লিখুন।", "Enter a valid email.") else null)
                AuthReferenceField(t("যাচাই করুন: ", "Verify: ") + lang.digits(vm.captcha.question), lang.digits(vm.answer), vm::editAnswer, t("উত্তর", "Answer"), "recovery-check", keyboard = KeyboardType.Number,
                    error = if (vm.validation == "answer") t("হিসাবের সঠিক উত্তরটি দিন।", "Enter the correct answer.") else null)
                AuthReferenceLink(t("অন্য প্রশ্ন", "New question"), vm::newQuestion)
                AuthReferenceLink(t("পুনরুদ্ধারের মাধ্যম", "Recovery methods"), vm::method)
            }
            RecoveryStep.Method -> {
                AuthReferenceHead(t("পুনরুদ্ধারের মাধ্যম", "Recovery methods"), t("এই অ্যাপে ইমেইল লিংক দিয়ে পুনরুদ্ধার করা যায়।", "Account recovery uses an email link."))
                AuthReferenceStatus(t("ইমেইল • নির্বাচিত", "Email • selected"), false)
                AuthReferenceStatus(t("মোবাইল • এসএমএস দিয়ে পাসওয়ার্ড পুনরুদ্ধার এখন চালু নেই।", "Mobile • SMS password recovery is not available."), false)
            }
            RecoveryStep.Review -> {
                AuthReferenceHead(t("লিংকের অনুরোধ", "Review reset request"), t("নিশ্চিত করার পরেই অনুরোধ পাঠানো হবে।", "Nothing is requested until you confirm."))
                AuthReferenceStatus(t("ইমেইল: ", "Email: ") + maskedRecoveryAddress(vm.email), false)
                AuthReferenceLink(t("ইমেইল সংশোধন", "Edit email"), vm::form, enabled = !busy)
                vm.result?.let { r -> if (r != RecoveryResult.Acknowledged) AuthReferenceStatus(when(r) {
                    RecoveryResult.InvalidAddress -> t("ইমেইলটি সংশোধন করে আবার চেষ্টা করুন।", "Check the email address and try again.")
                    RecoveryResult.RateLimited -> t("অনুরোধের সীমা পূর্ণ। কিছুক্ষণ পর আবার চেষ্টা করুন।", "Request limit reached. Try again later.")
                    RecoveryResult.Unavailable -> t("ইমেইল পুনরুদ্ধার সেবা এখন পাওয়া যাচ্ছে না।", "Email recovery is currently unavailable.")
                    else -> t("অনুরোধটি নিশ্চিত হয়নি। নতুন অনুরোধের আগে ইমেইল দেখুন।", "The request could not be confirmed. Check your email before requesting another link.")
                }) }
            }
            RecoveryStep.Receipt -> {
                AuthReferenceHead(t("অনুরোধ গ্রহণ করা হয়েছে", "Request received"), t("এই ইমেইলটি যোগ্য হলে রিসেটের নির্দেশনা পাবেন। ইনবক্স ও স্প্যাম ফোল্ডার দেখুন।", "If this email is eligible, you can receive reset instructions. Check your inbox and spam folder."))
                AuthReferenceStatus(t("এখানে কোনো ওটিপি দিতে হবে না। ইমেইলে পাওয়া লিংক থেকেই এগিয়ে যান।", "No code is entered here. Continue using the link in your email."), false)
            }
        }
    }
}
