package com.zylod.wholesale.ui.auth

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ResetPasswordRequest
import com.zylod.wholesale.data.api.parseErrorBody
import com.zylod.wholesale.session.PendingNativeAuth
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Holds no saved passwords. Successful HTTP transport alone is not proof of
 * a password change. A lost reply has an explicit unknown state. */
class ResetPasswordViewModel : ViewModel() {
    private val grant = PendingNativeAuth.currentReset()
    internal var outcome by mutableStateOf(if (grant == null) ResetOutcome.Expired else ResetOutcome.Ready); private set
    var busy by mutableStateOf(false); private set
    internal var validation by mutableStateOf<PasswordRule?>(null); private set
    fun clearValidation() { validation = null }
    fun forget() { grant?.let { PendingNativeAuth.clearReset(it) } }
    fun submit(password: String, confirm: String) {
        if (busy || outcome !in setOf(ResetOutcome.Ready, ResetOutcome.Declined, ResetOutcome.Limited)) return
        val evidence = grant?.takeIf { PendingNativeAuth.currentReset() === it } ?: run { outcome = ResetOutcome.Expired; return }
        validation = passwordResetRule(password, confirm)
        if (validation != null) return
        busy = true
        viewModelScope.launch {
            try {
                // This server was matched to the opening link, never inferred from a new probe.
                val r = ApiClient.authApi(evidence.origin).resetPassword(ResetPasswordRequest(evidence.token, password, confirm))
                outcome = resetOutcome(r.code(), r.body()?.success == true, if(r.isSuccessful) null else parseErrorBody(r.errorBody()).error)
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { outcome = ResetOutcome.Unknown }
            finally { busy = false }
            if (outcome in setOf(ResetOutcome.Updated, ResetOutcome.Expired, ResetOutcome.Unknown)) forget()
        }
    }
}

@Composable
fun ResetPasswordScreen(onSuccess: () -> Unit, onNewLink: () -> Unit, onBack: () -> Unit) {
    val vm: ResetPasswordViewModel = viewModel()
    val t = LocalZylodLanguage.current::choose
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var showRules by remember { mutableStateOf(false) }
    var discard by remember { mutableStateOf(false) }
    val leave: () -> Unit = { vm.forget(); onBack() }
    val back: () -> Unit = {
        if (!vm.busy) {
            if ((password.isNotEmpty() || confirm.isNotEmpty()) && vm.outcome !in setOf(ResetOutcome.Updated,ResetOutcome.Expired,ResetOutcome.Unknown)) discard=true else leave()
        }
    }
    BackHandler { back() }
    val expiry = vm.outcome == ResetOutcome.Expired
    val changed = vm.outcome == ResetOutcome.Updated
    val unknown = vm.outcome == ResetOutcome.Unknown
    LaunchedEffect(vm.outcome) { if (expiry || changed || unknown) { password=""; confirm="" } }
    val title = t("নতুন পাসওয়ার্ড", "New password")
    AuthReferenceFrame(title=title, onBack=back, modifier=Modifier.testTag("design-004-reset"), busy=vm.busy,
        action=when { expiry->t("নতুন লিংকের অনুরোধ", "Request a new link"); changed||unknown->t("লগইন করুন", "Sign in"); else->t("পাসওয়ার্ড সংরক্ষণ", "Save password") },
        onAction={ when { expiry->{vm.forget();onNewLink()}; changed||unknown->{vm.forget();onSuccess()}; else->vm.submit(password,confirm) } }) {
        when {
            expiry -> AuthReferenceHead(t("রিসেট লিংক পাওয়া যায়নি বা মেয়াদ শেষ", "Reset link missing or expired"),
                t("বৈধ ইমেইল লিংক থেকে খুলুন অথবা নতুন অনুরোধ করুন।", "Open a valid link from your email or request a new one."))
            changed -> AuthReferenceHead(t("পাসওয়ার্ড বদলেছে", "Password changed"), t("নতুন পাসওয়ার্ডে প্রবেশ করুন।", "Sign in with your new password."))
            unknown -> {
                AuthReferenceHead(t("পরিবর্তনটি নিশ্চিত হয়নি", "The change could not be confirmed"), t("একই অনুরোধ আবার পাঠানো হয়নি। নতুন পাসওয়ার্ডে প্রবেশ করে দেখুন।", "The request was not repeated. Try signing in with your new password."))
                AuthReferenceLink(t("নতুন লিংকের অনুরোধ", "Request a new link"), onNewLink)
            }
            else -> {
                AuthReferenceHead(title, t("নিরাপদ একটি নতুন পাসওয়ার্ড দিন।", "Choose a new password for your account."))
                AuthReferenceField(t("নতুন পাসওয়ার্ড", "New password"),password,{password=it;vm.clearValidation()},t("কমপক্ষে ৮ অক্ষর","At least 8 characters"),"reset-new-password",
                    enabled=!vm.busy,password=true, error=when(vm.validation){PasswordRule.Short->t("কমপক্ষে ৮ অক্ষর দিন।","Use at least 8 characters.");PasswordRule.Missing->if(password.isBlank())t("নতুন পাসওয়ার্ড দিন।","Enter a new password.") else null;else->null})
                AuthReferenceField(t("পাসওয়ার্ড নিশ্চিত করুন","Confirm password"),confirm,{confirm=it;vm.clearValidation()},t("আবার পাসওয়ার্ড লিখুন","Re-enter password"),"reset-confirm-password",
                    enabled=!vm.busy,password=true,error=when(vm.validation){PasswordRule.Mismatch->t("দুটি পাসওয়ার্ড মেলেনি।","The passwords do not match.");PasswordRule.Missing->if(confirm.isBlank())t("আবার পাসওয়ার্ড লিখুন।","Confirm the password.") else null;else->null})
                AuthReferenceLink(t("পাসওয়ার্ডের নিয়ম", "Password requirements"),{showRules=true},enabled=!vm.busy)
                if(vm.outcome==ResetOutcome.Limited) AuthReferenceStatus(t("অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।","Too many attempts. Try again later."))
                if(vm.outcome==ResetOutcome.Declined) AuthReferenceStatus(t("পরিবর্তনটি গ্রহণ করা হয়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।","The change was not accepted. Check the form and try again."))
            }
        }
    }
    if (showRules) AlertDialog(onDismissRequest={showRules=false},title={Text(t("পাসওয়ার্ডের নিয়ম","Password requirements"))},
        text={Text(t("কমপক্ষে ৮টি অক্ষর দিন। নিশ্চিতকরণে একই পাসওয়ার্ড লিখুন।","Use at least 8 characters and enter the same password in both fields."))},
        confirmButton={TextButton(onClick={showRules=false}){Text(t("বুঝেছি","Got it"))}})
    if (discard) AlertDialog(onDismissRequest={discard=false},title={Text(t("অসম্পূর্ণ ফর্ম ছাড়বেন?","Leave this form?"))},
        text={Text(t("লেখা পাসওয়ার্ড সংরক্ষণ করা হবে না।","Your password entries will not be saved."))},
        confirmButton={TextButton(onClick={discard=false;leave()}){Text(t("ছেড়ে যান","Leave"))}},
        dismissButton={TextButton(onClick={discard=false}){Text(t("লিখতে থাকুন","Keep editing"))}})
}
