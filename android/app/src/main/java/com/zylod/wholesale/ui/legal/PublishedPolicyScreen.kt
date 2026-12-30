package com.zylod.wholesale.ui.legal

import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import com.zylod.wholesale.ui.auth.*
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

internal enum class PolicyRoute(val kind: PolicyKind) {
    TERMS(PolicyKind.TERMS), PRIVACY(PolicyKind.PRIVACY),
    BUYER(PolicyKind.TERMS), SELLER(PolicyKind.TERMS), HISTORY(PolicyKind.TERMS),
    TERMS_FAQ(PolicyKind.TERMS), PRIVACY_FAQ(PolicyKind.PRIVACY),
    COLLECTION(PolicyKind.PRIVACY), RIGHTS(PolicyKind.PRIVACY), DELETION(PolicyKind.PRIVACY);
    val faqOnly get() = this == TERMS_FAQ || this == PRIVACY_FAQ
}

private enum class PolicyStatus { LOADING, READY, MISSING, ERROR }
private enum class ReceiptStatus { CLOSED, LOADING, READY, EMPTY, SIGN_IN, ERROR }
private data class PublishedState(
    val document: RegistrationPolicyDocument? = null,
    val docStatus: PolicyStatus = PolicyStatus.LOADING,
    val faqStatus: PolicyStatus = PolicyStatus.LOADING,
    val faqs: List<PublishedPolicyFaq> = emptyList(),
    val receiptStatus: ReceiptStatus = ReceiptStatus.CLOSED,
    val receipt: RegistrationConsentReceipt? = null,
    val archive: RegistrationPolicyDocument? = null,
    val archiveLoading: Boolean = false,
    val archiveError: Boolean = false,
)

private class PolicyViewModel(private val context: Context, private val kind: PolicyKind) : ViewModel() {
    private val _state = MutableStateFlow(PublishedState())
    val state: StateFlow<PublishedState> = _state
    private var origin: String? = null
    private var owner: String? = null
    private var ownerApi: RegistrationReceiptApi? = null

    fun load() {
        if (_state.value.docStatus == PolicyStatus.LOADING && origin != null) return
        _state.update { it.copy(docStatus = PolicyStatus.LOADING, faqStatus = PolicyStatus.LOADING, document = null, faqs = emptyList()) }
        viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(context).trimEnd('/')
                if (origin != null && origin != base) clearReceipt()
                origin = base
                val retrofit = ApiClient.retrofit(base)
                launch { loadDoc(retrofit.create(RegistrationPoliciesApi::class.java)) }
                launch { loadFaq(retrofit.create(PublishedPolicyApi::class.java)) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { _state.update { it.copy(docStatus = PolicyStatus.ERROR, faqStatus = PolicyStatus.ERROR) } }
        }
    }
    private suspend fun loadDoc(api: RegistrationPoliciesApi) {
        try {
            val response = api.get(kind.docType)
            val doc = response.body()?.takeIf { response.isSuccessful && it.success }?.data?.document?.takeIf { publishedContentAvailable(kind, it) }
            _state.update { it.copy(document = doc, docStatus = when {
                response.code() == 404 -> PolicyStatus.MISSING
                doc != null -> PolicyStatus.READY
                else -> PolicyStatus.ERROR
            }) }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { _state.update { it.copy(docStatus = PolicyStatus.ERROR) } }
    }
    private suspend fun loadFaq(api: PublishedPolicyApi) {
        try {
            val response = api.faqs(kind.docType)
            val rows = response.body()?.takeIf { response.isSuccessful && it.success }?.data
            _state.update { it.copy(
                faqs = rows.orEmpty().filter { faq -> faq.valid(kind.docType) }.distinctBy { faq -> faq.id },
                faqStatus = if (rows != null) PolicyStatus.READY else PolicyStatus.ERROR,
            ) }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { _state.update { it.copy(faqStatus = PolicyStatus.ERROR) } }
    }
    fun clearReceipt() {
        owner = null; ownerApi = null
        _state.update { it.copy(receiptStatus = ReceiptStatus.CLOSED, receipt = null, archive = null, archiveLoading = false, archiveError = false) }
    }
    fun isReceiptOwned(): Boolean = owner != null && owner == SessionManager.token()
    fun invalidateReceiptIfChanged() {
        if (owner != null && !isReceiptOwned()) clearReceipt()
    }
    fun loadReceipt() {
        if (_state.value.receiptStatus == ReceiptStatus.LOADING) return
        clearReceipt()
        val token = SessionManager.token()
        if (token == null) {
            _state.update { it.copy(receiptStatus = ReceiptStatus.SIGN_IN) }; return
        }
        owner = token
        _state.update { it.copy(receiptStatus = ReceiptStatus.LOADING) }
        viewModelScope.launch {
            try {
                val base = origin ?: run {
                    _state.update { it.copy(receiptStatus = ReceiptStatus.ERROR) }; return@launch
                }
                val client = OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS)
                    .addInterceptor { chain ->
                        chain.proceed(chain.request().newBuilder().header("Authorization", "Bearer " + token).build())
                    }.build()
                val api = Retrofit.Builder().baseUrl(base + "/").client(client)
                    .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
                    .create(RegistrationReceiptApi::class.java)
                val response = api.receipt()
                if (owner != token || SessionManager.token() != token) { invalidateReceiptIfChanged(); return@launch }
                ownerApi = api
                val payload = response.body()?.takeIf { response.isSuccessful && it.success }?.data
                val receipt = payload?.registrationConsent
                val usableReceipt = receipt?.takeIf { it.id.isNotBlank() && it.acceptedAt.isNotBlank() &&
                    it.uiLanguage in setOf("bn-BD", "en") && it.terms.isUsable() && it.privacy.isUsable() }
                _state.update { it.copy(receipt = usableReceipt, receiptStatus = when {
                    response.code() == 401 || response.code() == 403 -> ReceiptStatus.SIGN_IN
                    payload == null -> ReceiptStatus.ERROR
                    receipt == null -> ReceiptStatus.EMPTY
                    usableReceipt == null -> ReceiptStatus.ERROR
                    else -> ReceiptStatus.READY
                }) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (owner == token && SessionManager.token() == token) _state.update { it.copy(receiptStatus = ReceiptStatus.ERROR) }
            }
        }
    }
    fun loadArchive() {
        val expected = _state.value.receipt ?: return
        val token = owner ?: return
        val api = ownerApi ?: return
        if (!isReceiptOwned() || _state.value.archiveLoading) return
        _state.update { it.copy(archive = null, archiveLoading = true, archiveError = false) }
        viewModelScope.launch {
            try {
                val response = api.receipt(kind.receiptKey)
                if (owner != token || SessionManager.token() != token) { invalidateReceiptIfChanged(); return@launch }
                val payload = response.body()?.takeIf { response.isSuccessful && it.success }?.data
                val archive = recordedDocument(kind, expected, payload)
                _state.update { it.copy(archive = archive, archiveLoading = false, archiveError = archive == null) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (owner == token && SessionManager.token() == token) _state.update { it.copy(archiveLoading = false, archiveError = true) }
            }
        }
    }
    fun closeArchive() { _state.update { it.copy(archive = null, archiveError = false) } }
}
private class PolicyVmFactory(private val context: Context, private val kind: PolicyKind) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = PolicyViewModel(context, kind) as T
}

@Composable
internal fun PublishedPolicyScreen(route: PolicyRoute, onBack: (() -> Unit)?, openPage: (String, String) -> Unit) {
    val context = LocalContext.current
    val vm: PolicyViewModel = viewModel(key = "policy-" + route.name, factory = PolicyVmFactory(context.applicationContext, route.kind))
    val state by vm.state.collectAsStateWithLifecycle()
    val preferBn = LocalZylodLanguage.current.code != "en"
    val terms = route.kind == PolicyKind.TERMS
    val title = when (route) {
        PolicyRoute.TERMS -> zText("ব্যবহারের শর্ত", "Terms of service")
        PolicyRoute.PRIVACY -> zText("গোপনীয়তা নীতি", "Privacy policy")
        PolicyRoute.BUYER -> zText("ক্রেতার শর্ত", "Buyer terms")
        PolicyRoute.SELLER -> zText("বিক্রেতার শর্ত", "Seller terms")
        PolicyRoute.HISTORY -> zText("শর্তাবলির ইতিহাস", "Terms history")
        PolicyRoute.TERMS_FAQ -> zText("শর্তের সাধারণ প্রশ্ন", "Terms FAQ")
        PolicyRoute.PRIVACY_FAQ -> zText("গোপনীয়তার সাধারণ প্রশ্ন", "Privacy FAQ")
        PolicyRoute.COLLECTION -> zText("তথ্য সংগ্রহের বিবরণ", "Data collection")
        PolicyRoute.RIGHTS -> zText("ডেটা অধিকার", "Data rights")
        PolicyRoute.DELETION -> zText("ডেটা মোছার পথ", "Data deletion")
    }
    LaunchedEffect(Unit) {
        vm.load()
        while (true) { vm.invalidateReceiptIfChanged(); delay(500L) }
    }
    DisposableEffect(Unit) { onDispose { vm.clearReceipt() } }
    val privateVisible = vm.isReceiptOwned()
    AuthReferenceFrame(
        title = title, onBack = onBack, onMore = { openPage("help-center", "") },
        action = if (terms) zText("সহায়তা", "Help") else zText("গোপনীয়তা সেটিংস", "Privacy settings"),
        onAction = { openPage(if (terms) "help-center" else "privacy-settings", "") },
    ) {
        if (!route.faqOnly) {
            if (route == PolicyRoute.BUYER || route == PolicyRoute.SELLER) {
                AuthReferenceStatus(zText("আলাদা ভূমিকার চুক্তির প্রকাশিত নথি এখানে নেই। নিচে বর্তমান সাধারণ ব্যবহারের শর্ত দেখানো হচ্ছে।",
                    "No separately published role-specific agreement is available here. The current general terms are shown below."), isError = false)
            }
            if (route == PolicyRoute.COLLECTION || route == PolicyRoute.RIGHTS || route == PolicyRoute.DELETION) {
                AuthReferenceStatus(zText("তথ্য, অধিকার ও সংরক্ষণ বিষয়ে বর্তমান প্রকাশিত গোপনীয়তা নীতিটি দেখুন। এখানে অতিরিক্ত আইনি প্রতিশ্রুতি দেওয়া হয় না।",
                    "Refer to the current published privacy policy for information, rights and retention. This screen makes no additional legal promises."), isError = false)
            }
            if (route == PolicyRoute.HISTORY) {
                AuthReferenceStatus(zText("সর্বসাধারণের পূর্ণ সংশোধনী ইতিহাস প্রকাশের জন্য আলাদা তথ্যসূত্র নেই। বর্তমান শর্ত এবং আপনার নিজের নিবন্ধনের রেকর্ড পৃথকভাবে দেখানো হয়।",
                    "No separate public amendment archive is available. Current terms and your own registration record are shown separately."), isError = false)
            }
            Text(zText("প্রকাশিত নথি", "Published document"), fontWeight = FontWeight.Bold, fontSize = 16.sp)
            when (state.docStatus) {
                PolicyStatus.LOADING -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                PolicyStatus.MISSING -> {
                    AuthReferenceStatus(zText("বর্তমানে কোনো প্রকাশিত নথি পাওয়া যায়নি।", "No published document is currently available."))
                    AuthReferenceLink(zText("আবার চেষ্টা করুন", "Retry"), vm::load)
                }
                PolicyStatus.ERROR -> {
                    AuthReferenceStatus(zText("প্রকাশিত নথি লোড হয়নি।", "Could not load the published document."))
                    AuthReferenceLink(zText("আবার চেষ্টা করুন", "Retry"), vm::load)
                }
                PolicyStatus.READY -> state.document?.let { PolicyDocumentCard(it, preferBn) }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(zText("নিবন্ধনের সম্মতির রেকর্ড", "Registration consent record"), fontWeight = FontWeight.Bold, fontSize = 15.sp,
                    modifier = Modifier.weight(1f))
                AuthReferenceLink(zText("দেখুন", "View"), vm::loadReceipt, enabled = state.receiptStatus != ReceiptStatus.LOADING)
            }
            if (state.receiptStatus == ReceiptStatus.SIGN_IN) {
                AuthReferenceStatus(zText("নিজের রেকর্ড দেখতে লগইন করুন।", "Sign in to view your own record."), isError = false)
                AuthReferenceLink(zText("লগইন করুন", "Log in"), { openPage("login", "") })
            }
            if (privateVisible) when (state.receiptStatus) {
                ReceiptStatus.LOADING -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                ReceiptStatus.EMPTY -> AuthReferenceStatus(zText("এই অ্যাকাউন্টে নিবন্ধনের সম্মতি রেকর্ড পাওয়া যায়নি।", "No registration consent record was found for this account."), isError = false)
                ReceiptStatus.ERROR -> AuthReferenceStatus(zText("রেকর্ড লোড হয়নি। আবার চেষ্টা করুন।", "Could not load the record. Try again."))
                ReceiptStatus.READY -> state.receipt?.let { receipt ->
                    PolicyReceiptCard(route.kind, receipt, state.document, state.docStatus, vm::loadArchive, state.archiveLoading)
                    if (state.archiveError) AuthReferenceStatus(zText("সম্মত নথির সঠিক সংস্করণ লোড হয়নি।", "Could not load the exact accepted revision."))
                }
                else -> Unit
            }
        }
        if (route.faqOnly || route == PolicyRoute.TERMS || route == PolicyRoute.PRIVACY) {
            Text(zText("সাধারণ প্রশ্ন", "Frequently asked questions"), fontWeight = FontWeight.Bold, fontSize = 16.sp)
            when (state.faqStatus) {
                PolicyStatus.LOADING -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                PolicyStatus.ERROR -> {
                    AuthReferenceStatus(zText("প্রশ্নের তালিকা লোড হয়নি।", "Could not load FAQs."))
                    AuthReferenceLink(zText("আবার চেষ্টা করুন", "Retry"), vm::load)
                }
                else -> {
                    if (state.faqs.isEmpty()) Text(zText("এখন কোনো প্রকাশিত প্রশ্ন নেই।", "There are no published FAQs yet."))
                    else state.faqs.forEach { item -> key(item.id) { PolicyFaqCard(item, preferBn) } }
                }
            }
        }
        when (route) {
            PolicyRoute.TERMS -> {
                PolicyLink(zText("ক্রেতার শর্ত", "Buyer terms"), "buyer-terms", openPage)
                PolicyLink(zText("বিক্রেতার শর্ত", "Seller terms"), "seller-terms", openPage)
                PolicyLink(zText("শর্তাবলির ইতিহাস", "Terms history"), "terms-history", openPage)
                PolicyLink(zText("শর্তের সাধারণ প্রশ্ন", "Terms FAQ"), "terms-faq", openPage)
            }
            PolicyRoute.PRIVACY -> {
                PolicyLink(zText("তথ্য সংগ্রহের বিবরণ", "Data collection"), "data-collection", openPage)
                PolicyLink(zText("ডেটা অধিকার", "Data rights"), "data-rights", openPage)
                PolicyLink(zText("গোপনীয়তার সাধারণ প্রশ্ন", "Privacy FAQ"), "privacy-faq", openPage)
                PolicyLink(zText("ডেটা মোছার পথ", "Data deletion"), "data-deletion", openPage)
            }
            PolicyRoute.RIGHTS, PolicyRoute.DELETION -> {
                PolicyLink(zText("গোপনীয়তা সেটিংস", "Privacy settings"), "privacy-settings", openPage)
                PolicyLink(zText("অ্যাকাউন্ট মোছার সেটিংস", "Account deletion settings"), "delete-account", openPage)
            }
            else -> PolicyLink(if (terms) zText("ব্যবহারের শর্ত", "Terms of service") else zText("গোপনীয়তা নীতি", "Privacy policy"),
                if (terms) "terms-of-service" else "privacy-policy", openPage)
        }
    }
    if (privateVisible && state.archive != null) {
        val archive = state.archive ?: return
        AlertDialog(
            onDismissRequest = vm::closeArchive,
            title = { Text(zText("নিবন্ধনে সম্মত নথি", "Document accepted during registration")) },
            text = { Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) { PolicyDocumentCard(archive, preferBn) } },
            confirmButton = { TextButton(onClick = vm::closeArchive) { Text(zText("বন্ধ করুন", "Close")) } },
        )
    }
}
@Composable
private fun PolicyDocumentCard(doc: RegistrationPolicyDocument, preferBn: Boolean) {
    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(doc.displayedTitle(preferBn), fontSize = 18.sp, fontWeight = FontWeight.Bold)
            Text(zText("সংস্করণ", "Version") + ": " + LocalZylodLanguage.current.digits(doc.version.orEmpty()), fontSize = 13.sp)
            doc.effectiveDate?.takeIf(String::isNotBlank)?.let { Text(zText("কার্যকর তারিখ", "Effective date") + ": " + LocalZylodLanguage.current.digits(dhakaPolicyDate(it, false, preferBn)), fontSize = 13.sp) }
            if (preferBn && !doc.bengaliAvailable()) AuthReferenceStatus("প্রকাশিত বাংলা সংস্করণ নেই। মূল ইংরেজি নথি দেখানো হচ্ছে।", isError = false)
            if (!preferBn && (doc.titleEn.isNullOrBlank() || doc.contentEn.isNullOrBlank())) AuthReferenceStatus("A published English edition is unavailable. Showing the original Bengali document.", isError = false)
            HorizontalDivider()
            Text(doc.displayedContent(preferBn), fontSize = 14.sp, lineHeight = 22.sp, modifier = Modifier.testTag("published-policy-body"))
        }
    }
}
@Composable
private fun PolicyReceiptCard(kind: PolicyKind, receipt: RegistrationConsentReceipt, current: RegistrationPolicyDocument?, currentStatus: PolicyStatus, openArchive: () -> Unit, loading: Boolean) {
    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val ref = kind.reference(receipt)
            Text(zText("সম্মত সংস্করণ", "Accepted version") + ": " + LocalZylodLanguage.current.digits(ref.version), fontWeight = FontWeight.Bold)
            Text(zText("সম্মতির সময়", "Accepted at") + ": " + LocalZylodLanguage.current.digits(dhakaPolicyDate(receipt.acceptedAt, true, LocalZylodLanguage.current.code != "en")), fontSize = 13.sp)
            Text(zText("তৎকালীন ইন্টারফেস ভাষা", "UI language at registration") + ": " + receipt.uiLanguage, fontSize = 13.sp)
            Text(when {
                currentStatus == PolicyStatus.LOADING || currentStatus == PolicyStatus.ERROR -> zText("বর্তমান সংস্করণের সঙ্গে তুলনা করা যায়নি।", "Cannot compare with the current version.")
                else -> when (recordedRevision(kind, receipt, current)) {
                    RecordedRevision.CURRENT -> zText("রেকর্ডটি বর্তমানে প্রকাশিত একই নথির সংস্করণ।", "The record matches the current published revision.")
                    RecordedRevision.DIFFERENT -> zText("বর্তমান প্রকাশিত নথি রেকর্ডের সংস্করণ থেকে আলাদা।", "The current document differs from the recorded revision.")
                    RecordedRevision.NO_CURRENT -> zText("বর্তমানে প্রকাশিত নথি নেই; এটি পূর্বের নিবন্ধনের রেকর্ড।", "No current document is published; this is the historical registration record.")
                    RecordedRevision.UNAVAILABLE -> zText("বর্তমান সংস্করণের সঙ্গে তুলনা করা যায়নি।", "Cannot compare with the current version.")
                }
            }, fontSize = 13.sp)
            AuthReferenceLink(zText("সম্মত নথি খুলুন", "Open accepted document"), openArchive, enabled = !loading,
                modifier = Modifier.testTag("open-accepted-policy"))
            if (loading) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun PolicyFaqCard(faq: PublishedPolicyFaq, preferBn: Boolean) {
    var expanded by remember { mutableStateOf(false) }
    Surface(onClick = { expanded = !expanded }, shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(faq.question(preferBn), Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 14.sp)
                Text(if (expanded) "−" else "+")
            }
            if (expanded) {
                if (preferBn && !faq.hasBengali()) Text("প্রকাশিত বাংলা অনুবাদ নেই।", fontSize = 12.sp)
                if (!preferBn && !faq.hasEnglish()) Text("No published English translation.", fontSize = 12.sp)
                Text(faq.answer(preferBn), fontSize = 14.sp)
            }
        }
    }
}
@Composable private fun PolicyLink(text: String, route: String, openPage: (String, String) -> Unit) =
    AuthReferenceLink(text, { openPage(route, "") }, modifier = Modifier.fillMaxWidth())
