package com.zylod.wholesale.ui.auth

import android.content.Context
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.session.PendingRegistration
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

private const val TermsType = "terms_of_service"
private const val PrivacyType = "privacy_policy"

internal data class RegisterBuyerUiState(
    val policyLoading: Boolean = false,
    val terms: RegistrationPolicyDocument? = null,
    val privacy: RegistrationPolicyDocument? = null,
    val reviewed: Boolean = false,
    val uiLanguage: String = "bn-BD",
    val error: String? = null,
    val sending: Boolean = false,
    val otpSent: Boolean = false,
) {
    val consent get() = reviewedRegistrationConsent(terms, privacy, reviewed, uiLanguage)
}

internal class RegisterBuyerViewModel(private val appContext: Context) : ViewModel() {
    private val _state = MutableStateFlow(RegisterBuyerUiState())
    val state: StateFlow<RegisterBuyerUiState> = _state
    private var origin: String? = null
    var name by mutableStateOf("")
    var contact by mutableStateOf("")
    var password by mutableStateOf("")
    var phone by mutableStateOf(true)
    var business by mutableStateOf("retailer")
    fun discardDraft() { name = ""; contact = ""; password = ""; business = "retailer"; phone = true; PendingRegistration.clear() }
    override fun onCleared() { password = ""; contact = ""; super.onCleared() }
    fun loadPolicies() {
        if (_state.value.policyLoading || _state.value.sending) return
        _state.update { it.copy(policyLoading = true, terms = null, privacy = null, reviewed = false, error = null) }
        viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(appContext).trimEnd('/')
                val api = ApiClient.retrofit(base).create(RegistrationPoliciesApi::class.java)
                suspend fun read(type: String): RegistrationPolicyDocument? {
                    val response = api.get(type)
                    return response.body()?.takeIf { response.isSuccessful && it.success }
                        ?.data?.document?.takeIf { it.usable(type) }
                }
                val (terms, privacy) = coroutineScope {
                    val a = async { read(TermsType) }
                    val b = async { read(PrivacyType) }
                    a.await() to b.await()
                }
                origin = base
                _state.update { it.copy(policyLoading = false, terms = terms, privacy = privacy,
                    error = if (terms == null || privacy == null) "নিবন্ধনের বর্তমান শর্ত ও গোপনীয়তা নীতি এখন পাওয়া যাচ্ছে না।" else null) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                _state.update { it.copy(policyLoading = false, error = "নীতিমালা লোড হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।") }
            }
        }
    }
    fun review(accept: Boolean, language: String = "bn-BD") {
        _state.update { it.copy(reviewed = accept && it.terms != null && it.privacy != null, uiLanguage = language) }
    }
    fun consumeOtpSent() { _state.update { it.copy(otpSent = false) } }
    fun sendOtp(name: String, contact: String, password: String, phone: Boolean, businessType: String) {
        val prior = _state.value
        if (prior.sending || prior.otpSent || prior.policyLoading) return
        val target = normalizedBuyerContact(contact, phone)
        val consent = prior.consent
        val validation = when {
            name.isBlank() -> "পূর্ণ নাম লিখুন।"
            target == null -> "সঠিক মোবাইল নম্বর বা ইমেইল দিন।"
            businessType !in listOf("retailer", "wholesaler") -> "ব্যবসার ধরন নির্বাচন করুন।"
            password.length < 8 -> "পাসওয়ার্ডে কমপক্ষে ৮ অক্ষর থাকতে হবে।"
            password.lowercase() in listOf("password", "12345678", "qwerty123", "password123", "admin123", "letmein123") -> "আরও শক্তিশালী পাসওয়ার্ড দিন।"
            consent == null || origin == null -> "বর্তমান শর্তাবলি ও গোপনীয়তা নীতি পড়ে সম্মতি দিন।"
            else -> null
        }
        if (validation != null) { _state.update { it.copy(error = validation) }; return }
        val base = origin ?: return
        val recipient = target ?: return
        val accepted = consent ?: return
        PendingRegistration.clear()
        _state.update { it.copy(sending = true, error = null) }
        viewModelScope.launch {
            try {
                val response = ApiClient.authApi(base).otpSend(OtpSendRequest(recipient, "register"))
                val body = response.body()
                if (!response.isSuccessful) {
                    _state.update { it.copy(sending = false, error = registrationError(response.code(), parseErrorBody(response.errorBody()).code)) }
                    return@launch
                }
                val duration = challengeDuration(body, response.headers().getDate("Date")?.time ?: System.currentTimeMillis())
                if (duration == null) {
                    _state.update { it.copy(sending = false, error = "যাচাইকরণের মেয়াদ নিশ্চিত হয়নি। আবার চেষ্টা করুন।") }
                    return@launch
                }
                val now = SystemClock.elapsedRealtime()
                PendingRegistration.set(PendingRegistration.Payload(
                    userType = "buyer", fullName = name.trim(), email = recipient.takeUnless { phone },
                    phone = recipient.takeIf { phone }, password = password, businessType = businessType,
                    origin = base, consent = accepted, expiresElapsed = now + duration,
                    resendElapsed = now + 60_000L,
                    fixture = !body?.devCode.isNullOrBlank() || !body?.otpCode.isNullOrBlank(),
                ))
                _state.update { it.copy(sending = false, otpSent = true) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                _state.update { it.copy(sending = false, error = "কোড পাঠানোর ফল জানা যায়নি। কিছুক্ষণ পরে আবার চেষ্টা করুন।") }
            }
        }
    }
}

private class RegisterBuyerVmFactory(private val context: Context) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = RegisterBuyerViewModel(context) as T
}

@Composable
fun RegisterBuyerScreen(
    onOtpSent: (devCode: String) -> Unit,
    onLogin: () -> Unit,
    onSeller: (() -> Unit)? = null,
    onHelp: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    val vm: RegisterBuyerViewModel = viewModel(factory = RegisterBuyerVmFactory(context.applicationContext))
    val state by vm.state.collectAsStateWithLifecycle()
    val language = if (LocalZylodLanguage.current.code == "en") "en" else "bn-BD"
    LaunchedEffect(language) { if (state.uiLanguage != language) vm.review(false, language) }
    val name = vm.name
    val contact = vm.contact
    val password = vm.password
    val phone = vm.phone
    val business = vm.business
    var chooser by remember { mutableStateOf(false) }
    var policy by remember { mutableStateOf(false) }
    var confirmContact by remember { mutableStateOf(false) }
    var confirmDiscard by remember { mutableStateOf(false) }
    val back = {
        if (!state.sending) {
            if (name.isNotBlank() || contact.isNotBlank() || password.isNotBlank()) confirmDiscard = true
            else { vm.discardDraft(); onLogin() }
        }
    }
    BackHandler(onBack = back)
    LaunchedEffect(Unit) { vm.loadPolicies() }
    LaunchedEffect(state.otpSent) {
        if (state.otpSent) {
            vm.consumeOtpSent()
            onOtpSent("") // no PII, code or proof in navigation
        }
    }
    AuthReferenceFrame(
        title = "",
        onBack = back,
        onMore = onHelp,
        action = zText("অ্যাকাউন্ট খুলুন", "Create account"),
        onAction = { confirmContact = true },
        enabled = state.consent != null && state.uiLanguage == language && !state.policyLoading,
        busy = state.sending,
    ) {
        AuthReferenceHead(zText("অ্যাকাউন্ট খুলুন", "Create account"), zText("পাইকারি কেনাকাটা শুরু করুন", "Start buying wholesale"))
        AuthReferenceField(zText("পূর্ণ নাম", "Full name"), name, { vm.name = it }, zText("আপনার নাম", "Your name"), "register-name", enabled = !state.sending)
        AuthReferenceField(
            if (phone) zText("মোবাইল নম্বর", "Mobile number") else zText("ইমেইল", "Email"), contact, { vm.contact = it },
            if (phone) zText("০১XXXXXXXXX", "01XXXXXXXXX") else "name@example.com", "register-contact",
            enabled = !state.sending, keyboard = if (phone) KeyboardType.Phone else KeyboardType.Email,
        )
        AuthReferenceLink(if (phone) zText("ইমেইল ব্যবহার করুন", "Use email") else zText("মোবাইল নম্বর ব্যবহার করুন", "Use mobile number"), {
            vm.phone = !phone; vm.contact = ""
        }, enabled = !state.sending)
        Text(zText("ব্যবসার ধরন", "Business type"), fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Surface(
            onClick = { chooser = true }, enabled = !state.sending, shape = RoundedCornerShape(10.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("register-business"),
        ) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(if (business == "retailer") zText("খুচরা বিক্রেতা", "Retailer") else zText("পাইকার", "Wholesaler"), Modifier.weight(1f), fontSize = 14.sp)
                Text("⌄", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        AuthReferenceField(zText("পাসওয়ার্ড", "Password"), password, { vm.password = it }, zText("কমপক্ষে ৮ অক্ষর", "At least 8 characters"), "register-password",
            enabled = !state.sending, password = true)
        if (state.policyLoading) {
            LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            Text(zText("বর্তমান নীতিমালা লোড হচ্ছে…", "Loading current policies…"), fontSize = 13.sp)
        } else if (state.terms == null || state.privacy == null) {
            AuthReferenceLink(zText("নীতিমালা আবার লোড করুন", "Reload policies"), vm::loadPolicies, enabled = !state.sending)
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = state.reviewed, onCheckedChange = { if (it) policy = true else vm.review(false, language) },
                    enabled = !state.sending, modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).testTag("register-consent"))
                AuthReferenceLink(zText("শর্তাবলি ও গোপনীয়তা নীতি", "Terms and privacy policy"), { policy = true }, Modifier.weight(1f), enabled = !state.sending)
            }
        }
        state.error?.let { AuthReferenceStatus(registrationErrorLabel(it, language == "en")) }
        AuthReferenceLink(zText("ইতিমধ্যে অ্যাকাউন্ট আছে? লগইন করুন", "Have an account? Log in"), back, enabled = !state.sending)
    }
    if (confirmDiscard) AlertDialog(
        onDismissRequest = { confirmDiscard = false },
        title = { Text(zText("ফর্ম ছাড়বেন?", "Leave form?")) },
        text = { Text(zText("এখন পর্যন্ত দেওয়া তথ্য মুছে যাবে।", "Your current entries will be discarded.")) },
        confirmButton = { TextButton(onClick = { vm.discardDraft(); confirmDiscard = false; onLogin() }) { Text(zText("ছেড়ে যান", "Leave")) } },
        dismissButton = { TextButton(onClick = { confirmDiscard = false }) { Text(zText("ফর্মে থাকুন", "Keep editing")) } },
    )
    if (chooser) {
        var proposed by remember { mutableStateOf(business) }
        AlertDialog(
            onDismissRequest = { chooser = false },
            title = { Text(zText("ব্যবসার ধরন", "Business type")) },
            text = { Column {
                listOf("retailer" to zText("খুচরা", "Retailer"), "wholesaler" to zText("পাইকার", "Wholesaler")).forEach { (key, label) ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
                        .selectable(proposed == key, role = Role.RadioButton, onClick = { proposed = key }),
                        verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = proposed == key, onClick = null)
                        Spacer(Modifier.width(12.dp)); Text(label)
                    }
                }
                AuthReferenceLink(zText("বিক্রেতা নিবন্ধন", "Seller registration"), { chooser = false; onSeller?.invoke() }, enabled = onSeller != null)
            } },
            confirmButton = { TextButton(onClick = { vm.business = proposed; chooser = false }) { Text(zText("নির্বাচন করুন", "Select")) } },
            dismissButton = { TextButton(onClick = { chooser = false }) { Text(zText("বাতিল", "Cancel")) } },
        )
    }
    val terms = state.terms
    val privacy = state.privacy
    if (policy && terms != null && privacy != null) {
        RegistrationPolicyReview(terms, privacy, onCancel = { policy = false },
            onAccept = { vm.review(true, language); policy = false })
    }
    if (confirmContact) {
        val target = normalizedBuyerContact(contact, phone)
        AlertDialog(
            onDismissRequest = { confirmContact = false },
            title = { Text(zText("পরিচয় যাচাই শুরু", "Start identity verification")) },
            text = { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(if (phone) zText("পদ্ধতি: মোবাইল ওটিপি", "Method: mobile OTP") else zText("পদ্ধতি: ইমেইল ওটিপি", "Method: email OTP"))
                Text(zText("প্রাপক: ", "Recipient: ") + (target?.let { maskRegistrationContact(it, language != "en") } ?: zText("সঠিক যোগাযোগের তথ্য দিন", "Enter a valid contact")))
            } },
            confirmButton = { TextButton(onClick = {
                confirmContact = false; vm.sendOtp(name, contact, password, phone, business)
            }) { Text(zText("কোড পাঠান", "Send code")) } },
            dismissButton = { TextButton(onClick = { confirmContact = false }) { Text(zText("সংশোধন করুন", "Edit")) } },
        )
    }
}

@Composable
private fun RegistrationPolicyReview(
    terms: RegistrationPolicyDocument, privacy: RegistrationPolicyDocument,
    onCancel: () -> Unit, onAccept: () -> Unit,
) {
    var selected by remember { mutableStateOf<RegistrationPolicyDocument?>(null) }
    var termsRead by remember { mutableStateOf(false) }
    var privacyRead by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (selected == null) onCancel() else selected = null },
        title = { Text(selected?.displayedTitle(LocalZylodLanguage.current.code != "en") ?: zText("শর্তে সম্মতি", "Review and consent")) },
        text = {
            if (selected != null) {
                val doc = requireNotNull(selected)
                Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                    Text(zText("সংস্করণ: ", "Version: ") + doc.version.orEmpty())
                    if (LocalZylodLanguage.current.code != "en" && !doc.bengaliAvailable()) Text("প্রকাশিত বাংলা সংস্করণ নেই। নিচে মূল ইংরেজি নথি।", fontWeight = FontWeight.Bold)
                    if (LocalZylodLanguage.current.code == "en" && (doc.titleEn.isNullOrBlank() || doc.contentEn.isNullOrBlank())) Text("A published English edition is unavailable. The original Bengali document is shown.", fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(12.dp))
                    Text(doc.displayedContent(LocalZylodLanguage.current.code != "en"), fontSize = 14.sp)
                }
            } else Column {
                Text(zText("ব্যবহারের শর্ত • ", "Terms of service • ") + terms.version.orEmpty())
                AuthReferenceLink(if (termsRead) zText("পুনরায় পড়ুন", "Read again") else zText("ব্যবহারের শর্ত পড়ুন", "Read terms"), { selected = terms })
                Text(zText("গোপনীয়তা নীতি • ", "Privacy policy • ") + privacy.version.orEmpty())
                AuthReferenceLink(if (privacyRead) zText("পুনরায় পড়ুন", "Read again") else zText("গোপনীয়তা নীতি পড়ুন", "Read privacy policy"), { selected = privacy })
                Text(zText("নিবন্ধন সম্পন্ন হলে বর্তমান সংস্করণসহ সম্মতি রেকর্ড হবে।", "On registration, consent to the reviewed versions will be recorded."))
            }
        },
        confirmButton = {
            TextButton(enabled = selected != null || (termsRead && privacyRead), onClick = {
                when (selected) {
                    terms -> { termsRead = true; selected = null }
                    privacy -> { privacyRead = true; selected = null }
                    null -> onAccept()
                    else -> Unit
                }
            }) { Text(if (selected != null) zText("পড়েছি", "I have read this") else zText("সম্মতি দিচ্ছি", "I consent")) }
        },
        dismissButton = { TextButton(onClick = { if (selected != null) selected = null else onCancel() }) { Text(zText("ফিরে যান", "Go back")) } },
    )
}
